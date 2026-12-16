// Copy to <mobile target>/scripts/publish-update.mjs, next to fingerprint.mjs,
// and set SENTRY_ORG and SENTRY_PROJECT below. Publishes an over-the-air
// update to a build channel and uploads its source maps. Run it through
// env:exec, which adds the Sentry token from the secret store without
// writing it to a file:
//
//   "mobile:update:preview": "node scripts/env.mjs exec staging --only eas -- node apps/mobile/scripts/publish-update.mjs preview"
//   pnpm mobile:update:preview --message "…"
//   pnpm mobile:update:production --upload-only   (retry the maps upload only)
//
// It first checks that a finished build on the channel has this checkout's
// runtime fingerprint, since no other build would ever load the update.
// `--without-build` skips that, for publishing ahead of a build.
//
// The channel decides three things that must match the installed build:
// - APP_VARIANT: app.config.ts picks the bundle ID and scheme from it, and
//   the runtime fingerprint includes them. Without it the update resolves to
//   the development variant and no preview or production build accepts it.
// - `--environment`: EXPO_PUBLIC_* values are inlined at publish time; a bare
//   publish would bake in this machine's .env.local.
// - The maps come from the exact `dist/` just published; never rebuild in
//   between, or the debug IDs no longer match.
// - The OTA label (`<version> · <d mmm> · <short sha>`, standards/releases.md):
//   the commit's sha goes into the bundle as EXPO_PUBLIC_GIT_SHA, for the
//   About screen, and the label becomes the update message. Any `--message`
//   passed in is replaced, so every publish path names its update the same way.
//
// Production refuses to publish without SENTRY_AUTH_TOKEN. Preview publishes
// without it and says so, so the pipeline can be tried without the token.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { formatOtaLabel } from "./ota-label.mjs";
import { appRoot, fingerprint, PLATFORMS } from "./fingerprint.mjs";

const CHANNELS = ["preview", "production"];

const [channel, ...rest] = process.argv.slice(2);
if (!CHANNELS.includes(channel)) {
	console.error(
		`Usage: publish-update.mjs <${CHANNELS.join("|")}> [--upload-only] [--without-build] [eas update args]`,
	);
	process.exit(1);
}
// Production CI records the live commit before uploading the same dist with --upload-only.
const OWN_FLAGS = ["--upload-only", "--without-build", "--defer-upload"];
const uploadOnly = rest.includes("--upload-only");
const withoutBuild = rest.includes("--without-build");
const easArgs = withoutMessage(rest.filter((arg) => !OWN_FLAGS.includes(arg)));
const upload = Boolean(process.env.SENTRY_AUTH_TOKEN);

if (!upload) {
	const message = "SENTRY_AUTH_TOKEN is not set, so source maps cannot be uploaded.";
	if (channel === "production" || uploadOnly) {
		console.error(`${message} Refusing to continue.`);
		process.exit(1);
	}
	console.warn(`${message} Publishing to ${channel} without them.`);
}

const sha = spawnSync("git", ["rev-parse", "HEAD"], { cwd: appRoot, encoding: "utf8" }).stdout?.trim();
const { version } = JSON.parse(readFileSync(join(appRoot, "app.json"), "utf8")).expo;
const label = formatOtaLabel(version, new Date(), sha);

const {
	EXPO_TOKEN: expoToken,
	SENTRY_AUTH_TOKEN: sentryAuthToken,
	...baseEnv
} = process.env;

const sharedEnv = {
	...baseEnv,
	APP_VARIANT: channel,
	EXPO_PUBLIC_GIT_SHA: sha,
	// Same project as the @sentry/react-native plugin in app.json.
	SENTRY_ORG: "appelent",
	SENTRY_PROJECT: "foundry",
};

// Keep each credential out of the other tool's subprocess: `eas update` runs
// Expo/Metro config code and never needs SENTRY_AUTH_TOKEN; source-map upload
// never needs EXPO_TOKEN.
const easEnv = expoToken ? { ...sharedEnv, EXPO_TOKEN: expoToken } : sharedEnv;
const sentryEnv = sentryAuthToken
	? { ...sharedEnv, SENTRY_AUTH_TOKEN: sentryAuthToken }
	: sharedEnv;

/** `args` without `--message <text>`, `--message=<text>` and `-m <text>`. */
function withoutMessage(args) {
	const kept = [];
	for (let i = 0; i < args.length; i++) {
		if (args[i] === "--message" || args[i] === "-m") i++;
		else if (!args[i].startsWith("--message=")) kept.push(args[i]);
	}
	return kept;
}

function run(command, args, childEnv) {
	const result = spawnSync("pnpm", ["exec", command, ...args], {
		cwd: appRoot,
		env: childEnv,
		stdio: "inherit",
	});
	if (result.error) console.error(result.error.message);
	if (result.status !== 0) {
		if (command !== "eas") {
			console.error(
				"The update is published but its maps are not. Re-run with --upload-only; don't publish again.",
			);
		}
		process.exit(result.status || 1);
	}
}

/** Whether a finished build on this channel and platform has `runtime`. */
function hasBuild(platform, runtime) {
	const result = spawnSync(
		"pnpm",
		[
			"exec",
			"eas",
			"build:list",
			"--channel",
			channel,
			"--platform",
			platform,
			"--runtime-version",
			runtime,
			"--status",
			"finished",
			"--limit",
			"1",
			"--json",
			"--non-interactive",
		],
		{ cwd: appRoot, env: easEnv, encoding: "utf8" },
	);
	if (result.status !== 0) {
		console.error(result.stderr);
		process.exit(result.status || 1);
	}
	return JSON.parse(result.stdout).length > 0;
}

if (!uploadOnly && !withoutBuild) {
	const found = PLATFORMS.map((platform) => {
		const runtime = fingerprint(channel, platform).hash;
		const ok = hasBuild(platform, runtime);
		console.log(
			`${platform}: runtime ${runtime.slice(0, 12)}, ${ok ? "a build has it" : "no build has it"}`,
		);
		return ok;
	});
	if (!found.some(Boolean)) {
		console.error(
			`No finished ${channel} build has this runtime, so no installed app would load the update. Build first (native code or config changed), or pass --without-build to publish anyway.`,
		);
		process.exit(1);
	}
}

if (!uploadOnly) {
	run(
		"eas",
		[
			"update",
			"--channel",
			channel,
			"--environment",
			channel,
			"--message",
			label,
			...easArgs,
		],
		easEnv,
	);
	console.log(`OTA label: ${label}`);
}
if (upload && (uploadOnly || !rest.includes("--defer-upload"))) {
	run("sentry-expo-upload-sourcemaps", ["dist"], sentryEnv);
}
