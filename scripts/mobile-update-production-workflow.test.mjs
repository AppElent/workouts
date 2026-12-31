import { spawnSync } from "node:child_process";
import {
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Production OTA update workflow (releases 2.0.0, APP-1566): daily soaked
// updates from main plus manual hotfix-branch (`release/<version>`) publishes
// started from main so the `production` Environment stays limited to main.
const workflow = readFileSync(
	new URL("../.github/workflows/mobile-update-production.yml", import.meta.url),
	"utf8",
);
// Steps without comment lines, so the checks read only what runs.
const steps = workflow
	.slice(workflow.indexOf("    steps:"))
	.split("\n")
	.filter((line) => !line.trimStart().startsWith("#"))
	.join("\n");
const stepIndex = (marker) => {
	const index = steps.indexOf(marker);
	expect(index, marker).toBeGreaterThan(-1);
	return index;
};

describe("Mobile Update (production) workflow", () => {
	it("declares workflow_dispatch ref, sha, and force inputs alongside schedule", () => {
		const on = workflow.slice(
			workflow.indexOf("\non:"),
			workflow.indexOf("\nconcurrency:"),
		);
		expect(on).toContain("schedule:");
		expect(on).toContain("workflow_dispatch:");
		expect(on).toMatch(
			/ref:\n\s+description: .+\n\s+type: string\n\s+default: ""/,
		);
		expect(on).toMatch(
			/sha:\n\s+description: .+\n\s+type: string\n\s+default: ""/,
		);
		expect(on).toMatch(
			/force:\n\s+description: .+\n\s+type: boolean\n\s+default: false/,
		);
	});

	it("keeps the job limited to main and in the production Environment without deployment records", () => {
		expect(workflow).toContain("if: github.ref == 'refs/heads/main'");
		expect(workflow).toMatch(
			/environment:\n\s+name: production\n\s+deployment: false/,
		);
	});

	// APP-2331: the job-level `if:` ignores case, so a branch named `Main`
	// passes it; the first step checks the ref in the shell.
	it("refuses another ref in the shell before any other step", () => {
		const first = [...steps.matchAll(/^ {6}- name: (.+)$/gm)][0];
		expect(first[1]).toBe("Guard ref");
		const guard = steps.slice(
			first.index,
			stepIndex("name: Authorize hotfix dispatch"),
		);
		expect(guard).not.toMatch(/\n\s+if:/);
		expect(guard).toContain('if [ "$GITHUB_REF" != refs/heads/main ]; then');
		expect(guard).toContain("exit 1");
	});

	it("passes inputs.ref and inputs.sha through env only (never interpolated in run)", () => {
		expect(steps).toMatch(/REF: \$\{\{ inputs\.ref \}\}/);
		expect(steps).toMatch(/EXPECTED_SHA: \$\{\{ inputs\.sha \}\}/);
		for (const runBlock of steps.matchAll(
			/run:\s*\|?([\s\S]*?)(?=\n\s+- |\s*$)/g,
		)) {
			expect(runBlock[1]).not.toContain("inputs.ref");
			expect(runBlock[1]).not.toContain("inputs.sha");
		}
	});

	it("requires owner approval of a pinned SHA on a fresh hotfix dispatch before secrets", () => {
		const gate = steps.slice(
			stepIndex("name: Authorize hotfix dispatch"),
			stepIndex("name: Check Expo token"),
		);
		expect(gate).toContain("if: inputs.ref != ''");
		expect(gate).toContain("ACTOR_ID: ${{ github.actor_id }}");
		expect(gate).toContain("OWNER_ID: ${{ github.repository_owner_id }}");
		expect(gate).toContain("EXPECTED_SHA: ${{ inputs.sha }}");
		const check = (actor, sha, attempt = "1") =>
			spawnSync(
				"bash",
				["-c", gate.split("run: |")[1].split("\n      - ")[0]],
				{
					env: {
						ACTOR_ID: actor,
						OWNER_ID: "123",
						EXPECTED_SHA: sha,
						GITHUB_RUN_ATTEMPT: attempt,
					},
				},
			).status;
		const sha = "a".repeat(40);
		expect(check("123", sha)).toBe(0);
		expect(check("456", sha)).toBe(1);
		expect(check("123", "")).toBe(1);
		expect(check("123", sha, "2")).toBe(1);
		expect(steps).toContain('git checkout "$GITHUB_SHA" --');
	});

	it("scopes Expo and Sentry tokens to individual steps (none job-wide, none on checkout/install)", () => {
		const jobHeader = workflow.slice(
			workflow.indexOf("  publish:"),
			workflow.indexOf("    steps:"),
		);
		expect(jobHeader).not.toContain("EXPO_TOKEN");
		expect(jobHeader).not.toContain("SENTRY_AUTH_TOKEN");

		const checkoutStart = stepIndex("name: Check out the candidate");
		const matchStart = stepIndex("name: Match fingerprint");
		const publishStart = stepIndex("name: eas update");
		const checkoutStep = steps.slice(checkoutStart, matchStart);
		expect(checkoutStep).not.toContain("EXPO_TOKEN");
		expect(checkoutStep).not.toContain("SENTRY_AUTH_TOKEN");

		const beforePublish = steps.slice(0, publishStart);
		expect(beforePublish).not.toContain("SENTRY_AUTH_TOKEN");
		expect(steps.slice(publishStart)).toContain("SENTRY_AUTH_TOKEN");
	});

	it("picks candidate, checks Convex drift, checks out with gate and publish scripts from main, matches fingerprint, and publishes", () => {
		const pick = stepIndex("name: Pick the candidate");
		const drift = stepIndex("name: Production Convex has this commit");
		const checkout = stepIndex("name: Check out the candidate");
		const match = stepIndex("name: Match fingerprint");
		const publish = stepIndex("name: eas update");
		expect(pick).toBeLessThan(drift);
		expect(drift).toBeLessThan(checkout);
		expect(checkout).toBeLessThan(match);
		expect(match).toBeLessThan(publish);

		expect(steps).toContain(
			'node scripts/production-ota-candidate.mjs --platform "$PLATFORM" --tag "$TAG"',
		);
		expect(steps).toContain('node scripts/convex-drift.mjs --target "$COMMIT"');
		for (const scriptPath of [
			"apps/mobile/scripts/channel-runtime.mjs",
			"apps/mobile/scripts/fingerprint.mjs",
			"apps/mobile/scripts/ota-label.mjs",
			"apps/mobile/scripts/publish-update.mjs",
			"scripts/lib/ota-gates.mjs",
		]) {
			expect(steps).toContain(scriptPath);
		}
		expect(steps).toMatch(/\$\{\{ inputs\.force && '--force' \|\| '' \}\}/);
		expect(steps).toContain('ref="refs/tags/$TAG"');
		expect(steps).toContain(
			'git push --force-with-lease="$ref:$previous" origin "$commit:$ref"',
		);
	});

	// APP-2373: installs never hold a token that can move tags.
	it("keeps the publisher read-only and moves tags only from a separate job without installs", () => {
		const tagAt = workflow.indexOf("\n  tag:\n");
		expect(tagAt).toBeGreaterThan(-1);
		const publisher = workflow.slice(workflow.indexOf("\n  publish:\n"), tagAt);
		const writer = workflow.slice(tagAt);
		expect(publisher).toMatch(/permissions:\n\s+contents: read\n/);
		expect(publisher).not.toContain("contents: write");
		expect(publisher).not.toContain("git push");
		expect(publisher).toContain("name: publish (${{ matrix.platform }})");
		for (const job of [publisher, writer]) {
			const checkouts = [
				...job.matchAll(
					/uses: actions\/checkout@.+\n\s+with:\n((?:\s{10}.+\n)+)/g,
				),
			];
			expect(checkouts.length).toBeGreaterThan(0);
			for (const [, inputs] of checkouts) {
				expect(inputs).toContain("persist-credentials: false");
			}
		}
		expect(writer).toContain("needs: publish");
		expect(writer).toContain("if: always() && github.ref == 'refs/heads/main'");
		expect(writer).toMatch(
			/permissions:\n\s+contents: write\n(?:\s+#.*\n)?\s+actions: read\n/,
		);
		expect(writer).not.toMatch(
			/pnpm|npm |setup-node|\.github\/actions\/setup|node /,
		);
		expect(writer).not.toContain("secrets.");
		const guard = writer.split("      - name: ")[1];
		expect(guard).toMatch(/^Guard ref\n/);
		expect(guard).toContain('if [ "$GITHUB_REF" != refs/heads/main ]; then');
	});

	it("preserves the receipt of a successful publish before maps can fail, and records none for a failed publish", () => {
		const publisher = steps.slice(0, steps.indexOf("\n  tag:\n"));
		const at = (marker) => {
			const index = publisher.indexOf(marker);
			expect(index, marker).toBeGreaterThan(-1);
			return index;
		};
		expect(at("name: eas update")).toBeLessThan(
			at("name: Record confirmed publication"),
		);
		expect(at("name: Record confirmed publication")).toBeLessThan(
			at("name: Preserve publication"),
		);
		expect(at("name: Preserve publication")).toBeLessThan(
			at("name: Upload source maps"),
		);
		const publish = publisher.slice(
			at("name: eas update"),
			at("name: Upload source maps"),
		);
		const upload = publisher.slice(
			at("name: Upload source maps"),
			at("name: Store build due"),
		);
		expect(upload).toContain("steps.preserve.outcome == 'success'");
		expect(upload).not.toContain("EXPO_TOKEN");
		const shell = (step) => step.split("run: |")[1].split("\n      - ")[0];
		const script = [
			shell(publish),
			shell(publish.split("name: Record confirmed publication")[1]),
			shell(upload),
		].join("\n");
		const bin = mkdtempSync(join(tmpdir(), "ota-order-"));
		try {
			// Isolate PATH so neither git nor pnpm can reach a real remote.
			symlinkSync(process.execPath, join(bin, "node"));
			symlinkSync("/bin/cat", join(bin, "cat"));
			const stub = (name, body) =>
				writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
			stub("jq", "echo 1.0.0");
			stub("git", 'case "$1" in push) echo "$@";; *) echo abc1234;; esac');
			stub("pnpm", 'echo "$2"; [ "$2" != "$FAIL" ]');
			const run = (fail) => {
				rmSync(join(bin, "publication.txt"), { force: true });
				const result = spawnSync("/bin/bash", ["-e", "-c", script], {
					encoding: "utf8",
					env: {
						PATH: bin,
						RUNNER_TEMP: bin,
						PREVIOUS: "abc1234",
						FAIL: fail,
						CHANNEL: "production",
						PLATFORM: "ios",
						TAG: "ota-production-ios",
						COMMIT: "def5678",
						GITHUB_REPOSITORY: "AppElent/workouts",
						GITHUB_RUN_ID: "7",
						GITHUB_RUN_ATTEMPT: "1",
						SENTRY_AUTH_TOKEN: "stub",
						EXPO_TOKEN: "stub",
						GITHUB_STEP_SUMMARY: join(bin, "summary"),
					},
				});
				let receipt = "";
				try {
					receipt = readFileSync(join(bin, "publication.txt"), "utf8");
				} catch {}
				return { ...result, receipt };
			};
			const failed = run("eas");
			expect(failed.status).toBe(1);
			expect(failed.stdout.trim()).toBe("eas");
			expect(failed.receipt).toBe("");
			const maps = run("sentry-expo-upload-sourcemaps");
			expect(maps.status).toBe(1);
			expect(maps.stdout).toMatch(
				/eas\nOTA label: .*\nsentry-expo-upload-sourcemaps\n$/,
			);
			expect(maps.stdout).not.toContain("push");
			expect(maps.receipt).toBe(
				"AppElent/workouts:7:1:production:ios:def5678:ota-production-ios:abc1234\n",
			);
			expect(run("").status).toBe(0);
		} finally {
			rmSync(bin, { recursive: true, force: true });
		}
	});

	it("pins every third-party action to a commit", () => {
		for (const [, ref] of workflow.matchAll(/uses: ([^\s]+)/g)) {
			if (!ref.startsWith("./")) expect(ref).toMatch(/@[0-9a-f]{40}$/);
		}
	});
});
