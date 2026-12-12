#!/usr/bin/env node
// Selects the candidate commit for `.github/workflows/mobile-update-production.yml`.
//
// Daily runs (`REF` empty): picks the newest commit that soaked 24 hours on
// `preview` for this platform (`apps/mobile/scripts/soaked-commit.mjs`), checks
// that it is on `origin/main`, and skips when `ota-production-<platform>`
// already contains it or nothing the app bundles changed since that tag.
//
// Hotfix runs (`REF` set): validates `release/<MAJOR>.<MINOR>.<PATCH>` (and
// optional `EXPECTED_SHA`) before any git call, verifies `refs/heads/<ref>`
// exists on `origin`, fetches that branch, confirms it descends from release
// tag `v<version>` on `origin/main` (and matches `EXPECTED_SHA` when given),
// and outputs its head commit (skipping soak, on-main, and tag checks).
//
// Usage: node scripts/production-ota-candidate.mjs --platform <ios|android>
//   --tag <tag> [--summary <file>] [--output <file>]
// Reads `REF` and optional `EXPECTED_SHA` from `process.env` (never interpolated in shell).
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { realpath } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseExpectedSha, parseHotfixRef } from "./lib/ota-gates.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PLATFORMS = ["ios", "android"];
const TAG_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const SHA_PATTERN = /^[0-9a-f]{7,40}$/i;
const FULL_SHA_PATTERN = /^[0-9a-f]{40}$/i;

// convex/_generated: the app imports the API proxy from the root.
export const BUNDLE_PATHS = [
	"apps/mobile",
	"packages/core",
	"convex/_generated",
	"pnpm-lock.yaml",
];

export class CandidateError extends Error {}

function runGit(args, cwd) {
	const result = spawnSync("git", args, { cwd, encoding: "utf8" });
	if (result.error) {
		throw new CandidateError(`git ${args[0]} failed: ${result.error.message}`);
	}
	return result;
}

function requireGit(args, cwd, label) {
	const result = runGit(args, cwd);
	if (result.status !== 0) {
		const detail = result.stderr.trim() || `exit ${result.status}`;
		throw new CandidateError(`${label}: ${detail}`);
	}
	return result.stdout.trim();
}

function defaultFindSoaked(platform, cwd) {
	const result = spawnSync(
		"node",
		["apps/mobile/scripts/soaked-commit.mjs", platform, "preview", "24"],
		{ cwd, encoding: "utf8" },
	);
	if (result.stderr) process.stderr.write(result.stderr);
	if (result.error) {
		throw new CandidateError(
			`soaked-commit.mjs failed: ${result.error.message}`,
		);
	}
	if (result.status !== 0) {
		throw new CandidateError(
			`soaked-commit.mjs exited with status ${result.status}.`,
		);
	}
	return result.stdout.trim();
}

function commitSubject(commit, cwd) {
	return requireGit(
		["log", "-1", "--format=%s", commit],
		cwd,
		`Could not read commit subject for ${commit}`,
	).replace(/[\r\n]+/g, " ");
}

/**
 * Validates `ref`, confirms `refs/heads/<ref>` exists on `remote`, fetches it,
 * confirms its head descends from release tag `v<version>` on `<remote>/main`
 * (and matches `expectedSha` when given), and returns its 40-character head SHA.
 */
export function resolveHotfixBranch(
	ref,
	{ cwd = ROOT, remote = "origin", expectedSha = "" } = {},
) {
	let validRef;
	let pinnedSha;
	try {
		validRef = parseHotfixRef(ref);
		pinnedSha = parseExpectedSha(expectedSha);
	} catch (error) {
		throw new CandidateError(error.message);
	}
	if (!validRef) {
		throw new CandidateError("Hotfix ref must not be empty.");
	}

	const version = validRef.slice("release/".length);
	const releaseTag = `v${version}`;
	const releaseTagRef = `refs/tags/${releaseTag}`;
	if (
		runGit(["rev-parse", "-q", "--verify", `${releaseTagRef}^{commit}`], cwd)
			.status !== 0
	) {
		throw new CandidateError(
			`Release tag "${releaseTag}" does not exist; hotfix branch "${validRef}" must descend from "${releaseTag}".`,
		);
	}
	if (
		runGit(
			[
				"merge-base",
				"--is-ancestor",
				releaseTagRef,
				`refs/remotes/${remote}/main`,
			],
			cwd,
		).status !== 0
	) {
		throw new CandidateError(
			`Release tag "${releaseTag}" is not on ${remote}/main.`,
		);
	}

	const expectedRef = `refs/heads/${validRef}`;
	const listed = requireGit(
		["ls-remote", "--heads", remote, expectedRef],
		cwd,
		`Could not check hotfix branch "${validRef}" on ${remote}`,
	);
	const found = listed
		.split("\n")
		.filter(Boolean)
		.some((line) => line.split("\t")[1] === expectedRef);
	if (!found) {
		throw new CandidateError(
			`Hotfix branch "${validRef}" does not exist on ${remote}.`,
		);
	}

	const remoteRef = `refs/remotes/${remote}/${validRef}`;
	requireGit(
		["fetch", "--quiet", "--no-tags", remote, `+${expectedRef}:${remoteRef}`],
		cwd,
		`Could not fetch hotfix branch "${validRef}" from ${remote}`,
	);

	const commit = requireGit(
		["rev-parse", "--verify", `${remoteRef}^{commit}`],
		cwd,
		`Could not resolve head commit for "${validRef}"`,
	);
	if (!FULL_SHA_PATTERN.test(commit)) {
		throw new CandidateError(
			`Resolved unexpected commit SHA ${JSON.stringify(commit)} for "${validRef}".`,
		);
	}
	if (pinnedSha && commit.toLowerCase() !== pinnedSha) {
		throw new CandidateError(
			`Hotfix branch "${validRef}" is at ${commit}, expected ${pinnedSha}.`,
		);
	}
	if (
		runGit(["merge-base", "--is-ancestor", releaseTagRef, commit], cwd)
			.status !== 0
	) {
		throw new CandidateError(
			`Hotfix branch "${validRef}" (${commit.slice(0, 7)}) does not descend from release tag "${releaseTag}".`,
		);
	}
	return commit;
}

/**
 * Picks the production OTA candidate for one platform: either the head commit
 * of a validated hotfix branch (`ref`), or the newest soaked `preview` commit
 * on `main` when `ref` is empty.
 */
export function selectCandidate({
	platform,
	tag,
	ref = "",
	expectedSha = "",
	cwd = ROOT,
	remote = "origin",
	findSoaked = defaultFindSoaked,
}) {
	if (!PLATFORMS.includes(platform)) {
		throw new CandidateError(
			`Unknown platform ${JSON.stringify(platform)}; expected ${PLATFORMS.join(" or ")}.`,
		);
	}
	if (typeof tag !== "string" || !TAG_PATTERN.test(tag)) {
		throw new CandidateError(`Invalid tag ${JSON.stringify(tag)}.`);
	}

	let hotfixRef;
	let pinnedSha;
	try {
		hotfixRef = parseHotfixRef(ref);
		pinnedSha = parseExpectedSha(expectedSha);
	} catch (error) {
		throw new CandidateError(error.message);
	}

	if (pinnedSha && !hotfixRef) {
		throw new CandidateError(
			"Input sha requires ref to be set (release/<MAJOR>.<MINOR>.<PATCH>).",
		);
	}

	if (hotfixRef) {
		const commit = resolveHotfixBranch(hotfixRef, {
			cwd,
			remote,
			expectedSha: pinnedSha ?? "",
		});
		const subject = commitSubject(commit, cwd);
		return {
			commit,
			ref: hotfixRef,
			summary: `${platform} hotfix candidate from \`${hotfixRef}\`: \`${commit.slice(0, 7)}\` (${subject})`,
		};
	}

	const rawCommit = findSoaked(platform, cwd);
	if (!rawCommit) {
		return {
			commit: null,
			ref: "",
			summary: `${platform} skipped: no preview update is 24 hours old yet.`,
		};
	}
	if (!SHA_PATTERN.test(rawCommit)) {
		throw new CandidateError(
			`soaked-commit.mjs returned invalid commit ${JSON.stringify(rawCommit)}.`,
		);
	}

	const onMain = runGit(
		["merge-base", "--is-ancestor", rawCommit, `refs/remotes/${remote}/main`],
		cwd,
	);
	if (onMain.status !== 0) {
		const short = rawCommit.slice(0, 7);
		return {
			commit: null,
			ref: "",
			warning: `Soaked ${platform} preview commit ${short} is not on main; skipped.`,
			summary: `${platform} skipped: the soaked preview update \`${short}\` is not on main.`,
		};
	}

	const commit = requireGit(
		["rev-parse", "--verify", `${rawCommit}^{commit}`],
		cwd,
		`Could not resolve soaked commit ${rawCommit}`,
	);
	const short = commit.slice(0, 7);
	const tagRef = `refs/tags/${tag}`;
	if (runGit(["rev-parse", "-q", "--verify", tagRef], cwd).status === 0) {
		if (
			runGit(["merge-base", "--is-ancestor", commit, tagRef], cwd).status === 0
		) {
			return {
				commit: null,
				ref: "",
				summary: `${platform} skipped: \`${tag}\` already has the soaked commit \`${short}\`.`,
			};
		}
		// A divergent preview may predate the hotfix. For squash merges,
		// require the fix PR's acknowledgement in the soaked tree itself.
		if (
			runGit(["merge-base", "--is-ancestor", tagRef, commit], cwd).status !== 0
		) {
			const published = requireGit(
				["rev-parse", "--verify", `${tagRef}^{commit}`],
				cwd,
				"Cannot resolve production tag",
			);
			const landed = runGit(
				["show", `${commit}:.github/landed-production-hotfix`],
				cwd,
			);
			if (landed.status !== 0 || landed.stdout.trim() !== published) {
				return {
					commit: null,
					ref: "",
					summary: `${platform} skipped: soaked commit ${short} does not include production hotfix ${published}.`,
				};
			}
		}
		const diff = runGit(
			["diff", "--quiet", tagRef, commit, "--", ...BUNDLE_PATHS],
			cwd,
		);
		if (diff.status === 0) {
			return {
				commit: null,
				ref: "",
				summary: `${platform} skipped: nothing the app bundles changed between \`${tag}\` and \`${short}\`.`,
			};
		}
		if (diff.status !== 1) {
			throw new CandidateError(
				`Could not diff ${tag} and ${short}: ${diff.stderr.trim() || `exit ${diff.status}`}`,
			);
		}
	}

	const subject = commitSubject(commit, cwd);
	return {
		commit,
		ref: "",
		summary: `${platform} candidate: \`${short}\` (${subject})`,
	};
}

function option(args, name) {
	const index = args.indexOf(name);
	return index === -1 ? undefined : args[index + 1];
}

export function main(argv = process.argv.slice(2), deps = {}) {
	const platform = option(argv, "--platform");
	const tag = option(argv, "--tag");
	const summary = option(argv, "--summary");
	const output = option(argv, "--output");
	const ref = deps.ref ?? process.env.REF ?? "";
	const expectedSha = deps.expectedSha ?? process.env.EXPECTED_SHA ?? "";

	if (!platform || !tag) {
		console.error(
			"Usage: production-ota-candidate.mjs --platform <ios|android> --tag <tag> [--summary <file>] [--output <file>]",
		);
		return 2;
	}

	let result;
	try {
		result = selectCandidate({
			platform,
			tag,
			ref,
			expectedSha,
			cwd: deps.cwd ?? ROOT,
			remote: deps.remote ?? "origin",
			findSoaked: deps.findSoaked ?? defaultFindSoaked,
		});
	} catch (error) {
		if (!(error instanceof CandidateError)) throw error;
		const oneLine = error.message.replace(/[\r\n]+/g, " ");
		if (process.env.GITHUB_ACTIONS) console.log(`::error::${oneLine}`);
		console.error(error.message);
		if (summary) appendFileSync(summary, `❌ ${oneLine}\n`);
		return 1;
	}

	if (result.warning && process.env.GITHUB_ACTIONS) {
		console.log(`::warning::${result.warning}`);
	}
	console.log(result.summary);
	if (summary) appendFileSync(summary, `${result.summary}\n`);
	if (output && result.commit) {
		appendFileSync(output, `commit=${result.commit}\nref=${result.ref}\n`);
	}
	return 0;
}

if (
	process.argv[1] &&
	(await realpath(resolve(process.argv[1]))) === fileURLToPath(import.meta.url)
) {
	process.exitCode = main();
}
