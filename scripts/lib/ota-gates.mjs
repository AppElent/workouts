// Pure gates for the OTA workflows (developer-home toolkit/standards/releases.md).
// The CLIs that call EAS are apps/mobile/scripts/channel-runtime.mjs and
// apps/mobile/scripts/soaked-commit.mjs; candidate selection lives in
// scripts/production-ota-candidate.mjs.

/** Strict pattern for a production hotfix branch (`release/<MAJOR>.<MINOR>.<PATCH>`). */
export const HOTFIX_REF_PATTERN =
	/^release\/(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;

/** Strict pattern for an immutable full 40-character git commit SHA. */
export const EXPECTED_SHA_PATTERN = /^[0-9a-f]{40}$/i;

/**
 * Validates the `workflow_dispatch` `ref` input for a production hotfix update.
 * Returns `null` when unset or empty (use the daily soaked commit on `main`),
 * the validated branch name when it matches `release/<MAJOR>.<MINOR>.<PATCH>`,
 * and throws otherwise so callers fail before touching git.
 */
export function parseHotfixRef(ref) {
	if (ref == null || ref === "") return null;
	if (typeof ref !== "string" || !HOTFIX_REF_PATTERN.test(ref)) {
		throw new Error(
			`Invalid ref ${JSON.stringify(ref)}: expected release/<MAJOR>.<MINOR>.<PATCH> (for example release/1.0.0).`,
		);
	}
	return ref;
}

/**
 * Validates the optional `workflow_dispatch` `sha` input used to pin a hotfix
 * run to the exact commit approved by the owner. Returns `null` when unset or
 * empty, a lowercase 40-character SHA when valid, and throws otherwise.
 */
export function parseExpectedSha(sha) {
	if (sha == null || sha === "") return null;
	if (typeof sha !== "string" || !EXPECTED_SHA_PATTERN.test(sha)) {
		throw new Error(
			`Invalid sha ${JSON.stringify(sha)}: expected a full 40-character commit SHA.`,
		);
	}
	return sha.toLowerCase();
}

/**
 * The newest commit published to a channel for `platform` at least `hours`
 * ago: the one that has soaked on that platform. `updates` are EAS update
 * infos (`eas update:view --json`), in any order. Other platforms'
 * updates, roll-backs to the embedded bundle and updates without a commit
 * are skipped. Returns `{ commit, createdAt }` or null.
 */
export function soakedCommit(updates, now, hours, platform) {
	const cutoff = now.getTime() - hours * 3600 * 1000;
	const soaked = updates
		.filter((u) => u.platform === platform)
		.filter((u) => u.gitCommitHash && !u.isRollBackToEmbedded)
		.filter((u) => new Date(u.createdAt).getTime() <= cutoff)
		.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
	return soaked.length
		? { commit: soaked[0].gitCommitHash, createdAt: soaked[0].createdAt }
		: null;
}

/**
 * Which platforms may take an update: those where something on the channel
 * (an earlier update or a finished build) already runs this runtime. `force`
 * publishes every platform. `due` lists the platforms that need a new build.
 */
export function matchPlatforms(results, force = false) {
	const publish = [];
	const due = [];
	for (const { platform, updates, builds } of results) {
		if (force || updates > 0 || builds > 0) publish.push(platform);
		else due.push(platform);
	}
	return { publish, due };
}
