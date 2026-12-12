import { spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
	CandidateError,
	main,
	selectCandidate,
} from "./production-ota-candidate.mjs";

describe("production OTA candidate selection", () => {
	let base;
	let origin;
	let work;
	let runner;

	const git = (cwd, ...args) => {
		const result = spawnSync("git", args, { cwd, encoding: "utf8" });
		if (result.status !== 0) {
			throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
		}
		return result.stdout.trim();
	};

	const commitFile = (cwd, file, content, message) => {
		mkdirSync(join(cwd, dirname(file)), { recursive: true });
		writeFileSync(join(cwd, file), content);
		git(cwd, "add", "-A");
		git(cwd, "commit", "-qm", message);
		return git(cwd, "rev-parse", "HEAD");
	};

	const cloneMainOnly = () => {
		const dir = join(base, `runner-${Math.random().toString(36).slice(2, 8)}`);
		git(base, "clone", "--single-branch", "--branch", "main", origin, dir);
		return dir;
	};

	let v100;
	let mainTip;

	beforeEach(() => {
		base = mkdtempSync(join(tmpdir(), "prod-ota-candidate-"));
		origin = join(base, "origin.git");
		work = join(base, "work");
		git(base, "init", "--bare", "-q", "-b", "main", origin);
		git(base, "clone", "-q", origin, work);
		git(work, "config", "user.email", "test@example.com");
		git(work, "config", "user.name", "Test");
		git(work, "config", "commit.gpgsign", "false");
		git(work, "config", "core.hooksPath", "/dev/null");

		v100 = commitFile(
			work,
			"apps/mobile/app.json",
			'{"expo":{"version":"1.0.0"}}',
			"v1.0.0 base",
		);
		git(work, "tag", "v1.0.0", v100);
		mainTip = commitFile(
			work,
			"apps/mobile/src/screen.ts",
			"v2",
			"feat: newer on main",
		);
		git(work, "push", "-q", "-u", "origin", "main", "--tags");
		runner = cloneMainOnly();
	});

	afterEach(() => rmSync(base, { recursive: true, force: true }));

	it("rejects an invalid ref before touching git", () => {
		const notARepo = join(base, "not-a-repo");
		mkdirSync(notARepo);
		expect(() =>
			selectCandidate({
				platform: "ios",
				tag: "ota-production-ios",
				ref: "main",
				cwd: notARepo,
			}),
		).toThrow(CandidateError);
		expect(() =>
			selectCandidate({
				platform: "ios",
				tag: "ota-production-ios",
				ref: "release/1.0",
				cwd: notARepo,
			}),
		).toThrow(/expected release\/<MAJOR>\.<MINOR>\.<PATCH>/);
	});

	it("refuses a valid hotfix ref that does not exist as a branch on origin", () => {
		// Even if a tag or local branch has the same name, origin must have the branch.
		git(work, "tag", "release/1.0.0", v100);
		git(work, "push", "-q", "origin", "refs/tags/release/1.0.0");
		git(runner, "branch", "release/1.0.0", v100);

		expect(() =>
			selectCandidate({
				platform: "ios",
				tag: "ota-production-ios",
				ref: "release/1.0.0",
				cwd: runner,
			}),
		).toThrow('Hotfix branch "release/1.0.0" does not exist on origin.');
	});

	it("refuses a hotfix ref whose release tag v<version> is missing, off main, or not an ancestor", () => {
		// 1. Missing v9.9.9 tag
		git(work, "checkout", "-qb", "release/9.9.9", "v1.0.0");
		commitFile(work, "apps/mobile/src/fix.ts", "hotfix", "fix: missing tag");
		git(work, "push", "-q", "origin", "release/9.9.9");
		expect(() =>
			selectCandidate({
				platform: "ios",
				tag: "ota-production-ios",
				ref: "release/9.9.9",
				cwd: runner,
			}),
		).toThrow('Release tag "v9.9.9" does not exist');

		// 2. Release tag v2.0.0 exists, but is NOT on origin/main
		git(work, "checkout", "-qb", "release/2.0.0", "v1.0.0");
		const offMainCommit = commitFile(
			work,
			"apps/mobile/src/off.ts",
			"off",
			"off main",
		);
		git(work, "tag", "v2.0.0", offMainCommit);
		git(work, "push", "-q", "origin", "release/2.0.0", "refs/tags/v2.0.0");
		git(runner, "fetch", "-q", "origin", "--tags");
		expect(() =>
			selectCandidate({
				platform: "ios",
				tag: "ota-production-ios",
				ref: "release/2.0.0",
				cwd: runner,
			}),
		).toThrow('Release tag "v2.0.0" is not on origin/main.');

		// 3. Release tag v1.1.0 is on main, but release/1.1.0 does not descend from it
		git(work, "checkout", "-q", "main");
		git(work, "tag", "v1.1.0", mainTip);
		git(work, "push", "-q", "origin", "refs/tags/v1.1.0");
		git(work, "checkout", "-qb", "release/1.1.0", "v1.0.0");
		commitFile(work, "apps/mobile/src/old.ts", "old", "cut from wrong tag");
		git(work, "push", "-q", "origin", "release/1.1.0");
		git(runner, "fetch", "-q", "origin", "--tags");
		expect(() =>
			selectCandidate({
				platform: "ios",
				tag: "ota-production-ios",
				ref: "release/1.1.0",
				cwd: runner,
			}),
		).toThrow(/does not descend from release tag "v1\.1\.0"/);
	});

	it("enforces optional expectedSha pinning and refuses sha without ref", () => {
		expect(() =>
			selectCandidate({
				platform: "ios",
				tag: "ota-production-ios",
				expectedSha: v100,
				cwd: runner,
			}),
		).toThrow("Input sha requires ref to be set");

		git(work, "checkout", "-qb", "release/1.0.0", "v1.0.0");
		const hotfixSha = commitFile(
			work,
			"apps/mobile/src/fix.ts",
			"hotfix",
			"fix: pinned",
		);
		git(work, "push", "-q", "origin", "release/1.0.0");

		expect(() =>
			selectCandidate({
				platform: "ios",
				tag: "ota-production-ios",
				ref: "release/1.0.0",
				expectedSha: v100,
				cwd: runner,
			}),
		).toThrow(
			`Hotfix branch "release/1.0.0" is at ${hotfixSha}, expected ${v100}.`,
		);

		const pinned = selectCandidate({
			platform: "ios",
			tag: "ota-production-ios",
			ref: "release/1.0.0",
			expectedSha: hotfixSha.toUpperCase(),
			cwd: runner,
		});
		expect(pinned.commit).toBe(hotfixSha);
	});

	it("fetches and selects a valid hotfix branch head, skipping soak, on-main, and tag checks", () => {
		git(work, "checkout", "-qb", "release/1.0.0", "v1.0.0");
		const hotfixSha = commitFile(
			work,
			"apps/mobile/src/fix.ts",
			"hotfix",
			"fix: critical store bug",
		);
		git(work, "push", "-q", "origin", "release/1.0.0");
		// Tag already points at mainTip (and runner only cloned main, not release/1.0.0).
		git(runner, "tag", "-f", "ota-production-ios", mainTip);

		const findSoaked = () => {
			throw new Error("soaked-commit must not run for a hotfix ref");
		};
		const result = selectCandidate({
			platform: "ios",
			tag: "ota-production-ios",
			ref: "release/1.0.0",
			cwd: runner,
			findSoaked,
		});

		expect(result.commit).toBe(hotfixSha);
		expect(result.ref).toBe("release/1.0.0");
		expect(result.summary).toContain("release/1.0.0");
		expect(result.summary).toContain(hotfixSha.slice(0, 7));
		expect(result.summary).toContain("fix: critical store bug");
		// Confirm the commit is fetched locally and ready for git checkout --detach.
		expect(git(runner, "rev-parse", "--verify", `${hotfixSha}^{commit}`)).toBe(
			hotfixSha,
		);
	});

	it("behaves as today on daily runs without ref", () => {
		// 1. Nothing soaked
		expect(
			selectCandidate({
				platform: "ios",
				tag: "ota-production-ios",
				cwd: runner,
				findSoaked: () => "",
			}),
		).toEqual({
			commit: null,
			ref: "",
			summary: "ios skipped: no preview update is 24 hours old yet.",
		});

		// 2. Soaked commit not on main
		git(work, "checkout", "-qb", "side-branch", v100);
		const sideCommit = commitFile(work, "apps/mobile/src/side.ts", "x", "side");
		git(work, "push", "-q", "origin", "side-branch");
		git(runner, "fetch", "-q", "origin", "side-branch");
		const offMain = selectCandidate({
			platform: "ios",
			tag: "ota-production-ios",
			cwd: runner,
			findSoaked: () => sideCommit,
		});
		expect(offMain.commit).toBeNull();
		expect(offMain.warning).toContain("is not on main");

		// 3. First publish (no ota-production-ios tag yet)
		const first = selectCandidate({
			platform: "ios",
			tag: "ota-production-ios",
			cwd: runner,
			findSoaked: () => mainTip,
		});
		expect(first.commit).toBe(mainTip);
		expect(first.ref).toBe("");
		expect(first.summary).toContain(mainTip.slice(0, 7));
		expect(first.summary).toContain("feat: newer on main");

		// 4. Tag already has soaked commit
		git(runner, "tag", "-f", "ota-production-ios", mainTip);
		const already = selectCandidate({
			platform: "ios",
			tag: "ota-production-ios",
			cwd: runner,
			findSoaked: () => mainTip,
		});
		expect(already.commit).toBeNull();
		expect(already.summary).toContain("already has the soaked commit");

		// 5. Web-only commit after tag -> skipped
		git(work, "checkout", "-q", "main");
		const webOnly = commitFile(work, "src/web.ts", "web", "chore: web only");
		git(work, "push", "-q", "origin", "main");
		git(runner, "fetch", "-q", "origin", "main");
		const unchanged = selectCandidate({
			platform: "ios",
			tag: "ota-production-ios",
			cwd: runner,
			findSoaked: () => webOnly,
		});
		expect(unchanged.commit).toBeNull();
		expect(unchanged.summary).toContain("nothing the app bundles changed");
	});

	it("handles the next daily run after a hotfix moved ota-production-ios and the branch was deleted", () => {
		git(work, "checkout", "-qb", "release/1.0.0", "v1.0.0");
		const hotfixSha = commitFile(
			work,
			"apps/mobile/src/fix.ts",
			"hotfix",
			"fix: hotfix",
		);
		git(work, "push", "-q", "origin", "release/1.0.0");

		// Publish hotfix and move tag to hotfixSha, then delete release/1.0.0.
		const picked = selectCandidate({
			platform: "ios",
			tag: "ota-production-ios",
			ref: "release/1.0.0",
			cwd: runner,
		});
		expect(picked.commit).toBe(hotfixSha);
		git(runner, "tag", "-f", "ota-production-ios", hotfixSha);
		git(runner, "push", "-q", "-f", "origin", "refs/tags/ota-production-ios");
		git(work, "push", "-q", "origin", "--delete", "release/1.0.0");

		// Fresh daily runner clones main (with tags, without the deleted branch).
		const nextRunner = cloneMainOnly();
		// A single-branch clone omits tags unreachable from main.
		git(nextRunner, "fetch", "-q", "origin", "--tags");

		// Older soaked commit v1.0.0 is an ancestor of the hotfix tag -> skipped.
		const older = selectCandidate({
			platform: "ios",
			tag: "ota-production-ios",
			cwd: nextRunner,
			findSoaked: () => v100,
		});
		expect(older.commit).toBeNull();
		expect(older.summary).toContain("already has the soaked commit");

		// This divergent preview would otherwise undo the production fix.
		const newer = selectCandidate({
			platform: "ios",
			tag: "ota-production-ios",
			cwd: nextRunner,
			findSoaked: () => mainTip,
		});
		expect(newer.commit).toBeNull();
		expect(newer.summary).toContain(hotfixSha);
		git(work, "checkout", "-q", "main");
		git(work, "cherry-pick", "--no-commit", hotfixSha);
		const landed = commitFile(
			work,
			".github/landed-production-hotfix",
			hotfixSha,
			"fix: land production hotfix",
		);
		git(work, "push", "-q", "origin", "main");
		git(nextRunner, "fetch", "-q", "origin", "main");
		const daily = (sha) =>
			selectCandidate({
				platform: "ios",
				tag: "ota-production-ios",
				cwd: nextRunner,
				findSoaked: () => sha,
			});
		expect(daily(mainTip).commit).toBeNull();
		expect(daily(landed).commit).toBe(landed);
	});

	it("writes summary and output files through main() and exits 1 on invalid ref", () => {
		git(work, "checkout", "-qb", "release/1.0.0", "v1.0.0");
		const hotfixSha = commitFile(
			work,
			"apps/mobile/src/fix.ts",
			"hotfix",
			"fix: cli test",
		);
		git(work, "push", "-q", "origin", "release/1.0.0");

		const summaryFile = join(base, "summary.md");
		const outputFile = join(base, "output.txt");
		const ok = main(
			[
				"--platform",
				"ios",
				"--tag",
				"ota-production-ios",
				"--summary",
				summaryFile,
				"--output",
				outputFile,
			],
			{ cwd: runner, ref: "release/1.0.0" },
		);
		expect(ok).toBe(0);
		expect(readFileSync(summaryFile, "utf8")).toContain(
			`ios hotfix candidate from \`release/1.0.0\`: \`${hotfixSha.slice(0, 7)}\` (fix: cli test)`,
		);
		expect(readFileSync(outputFile, "utf8")).toBe(
			`commit=${hotfixSha}\nref=release/1.0.0\n`,
		);

		const badSummary = join(base, "bad-summary.md");
		const badOutput = join(base, "bad-output.txt");
		const fail = main(
			[
				"--platform",
				"ios",
				"--tag",
				"ota-production-ios",
				"--summary",
				badSummary,
				"--output",
				badOutput,
			],
			{ cwd: runner, ref: "release/bad\n::warning::injected" },
		);
		expect(fail).toBe(1);
		expect(readFileSync(badSummary, "utf8")).toContain("Invalid ref");
		expect(readFileSync(badSummary, "utf8")).not.toContain("\n::warning::");
	});
});
