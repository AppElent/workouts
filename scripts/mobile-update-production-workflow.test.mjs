import { readFileSync } from "node:fs";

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
	it("declares workflow_dispatch ref and force inputs alongside schedule", () => {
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
			/force:\n\s+description: .+\n\s+type: boolean\n\s+default: false/,
		);
	});

	it("keeps the job limited to main and in the production Environment without deployment records", () => {
		expect(workflow).toContain("if: github.ref == 'refs/heads/main'");
		expect(workflow).toMatch(
			/environment:\n\s+name: production\n\s+deployment: false/,
		);
	});

	it("passes inputs.ref through env only (never interpolated in run)", () => {
		expect(steps).toMatch(/REF: \$\{\{ inputs\.ref \}\}/);
		for (const runBlock of steps.matchAll(
			/run:\s*\|?([\s\S]*?)(?=\n\s+- |\s*$)/g,
		)) {
			expect(runBlock[1]).not.toContain("inputs.ref");
		}
	});

	it("picks candidate, checks Convex drift, checks out with gate scripts from main, matches fingerprint, and publishes", () => {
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
		expect(steps).toContain(
			"git checkout origin/main -- apps/mobile/scripts/channel-runtime.mjs scripts/lib/ota-gates.mjs",
		);
		expect(steps).toMatch(/\$\{\{ inputs\.force && '--force' \|\| '' \}\}/);
		expect(steps).toContain('git tag -f "$TAG" "$COMMIT"');
		expect(steps).toContain('git push -f origin "refs/tags/$TAG"');
	});

	it("pins every third-party action to a commit", () => {
		for (const [, ref] of workflow.matchAll(/uses: ([^\s]+)/g)) {
			if (!ref.startsWith("./")) expect(ref).toMatch(/@[0-9a-f]{40}$/);
		}
	});
});
