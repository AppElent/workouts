// Build, install and open the Foundry dev client on an iOS simulator or iPhone (APP-1305).
//
//   pnpm devbuild:ios [--device [<name|udid>]] [--port <port>] [--no-bundler] [--configuration <c>]
//
// Why not plain `expo run:ios`: since the Foundry watch target (APP-1178), the
// build also writes `Debug-watchsimulator` (or `Debug-watchos`). @expo/cli
// (58.1.x, `getAppBinaryPath`) picks the app to install from the build log by
// the *shortest* CONFIGURATION_BUILD_DIR and the *last* product name, so it
// lands on the watch product instead of the phone app (same bug as Fairway,
// AppElent/golf-app#205).
//
// This script runs the same xcodebuild (default DerivedData, so
// `scripts/run-mobile.mjs up` finds the result), asks Xcode for the phone app's
// path, then hands it to `expo run:ios --binary`, which installs, opens and
// starts Metro as usual. It never passes `-sdk`: the watch target would then
// compile against the iOS SDK and fail. `expo prebuild --platform ios` runs
// first, every time: it creates a missing `ios/`, re-applies config plugins and
// runs `pod install`, so a new or upgraded native module is in the build.
//
// `--device` with no value picks the one connected iPhone (like `expo run:ios
// --device` did, without its prompt); with a value it takes a simulator or
// iPhone name or UDID. Without `--device` it uses the booted iPhone simulator,
// else the first available one.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const appRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const iosDir = join(appRoot, "ios");

/**
 * The phone app among `xcodebuild -showBuildSettings -json` entries: the
 * target that wraps an `.app` for the iOS simulator or device, never the watch
 * app or an extension.
 */
export function phoneAppPath(entries) {
	const apps = entries
		.map((entry) => entry.buildSettings ?? {})
		.filter(
			(s) =>
				s.WRAPPER_EXTENSION === "app" &&
				(s.PLATFORM_NAME === "iphonesimulator" ||
					s.PLATFORM_NAME === "iphoneos"),
		);
	if (apps.length !== 1) {
		const names = apps.map((s) => s.FULL_PRODUCT_NAME).join(", ") || "none";
		throw new Error(
			`expected one iOS app target, found ${apps.length} (${names})`,
		);
	}
	return join(apps[0].TARGET_BUILD_DIR, apps[0].FULL_PRODUCT_NAME);
}

/**
 * Split our arguments into the device to build for and the rest, which go to
 * `expo run:ios` unchanged. `device` is `undefined` without `--device`, `""`
 * for a bare `--device`, else the name or UDID given.
 */
export function parseArgs(argv) {
	const rest = [];
	let device;
	let port = "";
	let configuration = "Debug";
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		const [flag, inline] = arg.includes("=")
			? arg.split(/=(.*)/s)
			: [arg, undefined];
		const value = () => inline ?? argv[++i] ?? "";
		if (flag === "--device" || flag === "-d") {
			const next = argv[i + 1];
			device =
				inline ?? (next !== undefined && !next.startsWith("-") ? value() : "");
		} else if (flag === "--configuration") configuration = value();
		else if (flag === "--port" || flag === "-p") {
			port = value();
			rest.push("--port", port);
		} else if (flag === "--binary")
			throw new Error("--binary: use `expo run:ios --binary` directly");
		else rest.push(arg);
	}
	return { device, port, configuration, rest };
}

/**
 * The simulator named or with that UDID, else the first booted iPhone
 * simulator, else the first available one (expo boots it). Returns `undefined`
 * when `wanted` names no simulator, so the caller can look for an iPhone.
 */
export function pickSimulator(simctlDevices, wanted) {
	const ios = Object.entries(simctlDevices)
		.filter(([runtime]) => runtime.includes("iOS"))
		.flatMap(([, list]) => list)
		.filter((d) => d.isAvailable);
	if (wanted) return ios.find((d) => d.udid === wanted || d.name === wanted);
	const iphones = ios.filter((d) => d.name.startsWith("iPhone"));
	const pick = iphones.find((d) => d.state === "Booted") ?? iphones[0];
	if (!pick)
		throw new Error(
			"no available iPhone simulator; create one in Xcode or pass --device",
		);
	return pick;
}

/**
 * The paired iPhone or iPad from `xcrun devicectl list devices --json-output`:
 * the one named or with that UDID, or with a bare `--device` the only one.
 */
export function pickPhysicalDevice(devicectlJson, wanted) {
	const devices = (devicectlJson?.result?.devices ?? [])
		.filter(
			(d) =>
				d.hardwareProperties?.reality === "physical" &&
				d.hardwareProperties?.platform === "iOS" &&
				d.connectionProperties?.pairingState === "paired" &&
				d.connectionProperties?.tunnelState !== "unavailable",
		)
		.map((d) => ({
			name: d.deviceProperties?.name ?? "",
			udid: d.hardwareProperties.udid,
		}));
	if (wanted) {
		const match = devices.find((d) => d.udid === wanted || d.name === wanted);
		if (!match)
			throw new Error(
				`no available iOS simulator or paired iPhone named or with UDID "${wanted}"`,
			);
		return match;
	}
	if (devices.length !== 1) {
		const names = devices.map((d) => d.name).join(", ") || "none";
		throw new Error(
			`--device without a name needs exactly one paired iPhone, found ${devices.length} (${names}); pass --device <name|udid>`,
		);
	}
	return devices[0];
}

function run(cmd, args, options = {}) {
	const r = spawnSync(cmd, args, {
		cwd: appRoot,
		stdio: "inherit",
		...options,
	});
	if (r.status !== 0) {
		console.error(
			`devbuild:ios: ${cmd} ${args.join(" ")} failed (${r.status ?? r.signal})`,
		);
		process.exit(r.status || 1);
	}
	return r;
}

function workspaceName() {
	const found = existsSync(iosDir)
		? readdirSync(iosDir).filter((f) => f.endsWith(".xcworkspace"))
		: [];
	return found.length === 1 ? found[0] : "";
}

function listSimulators() {
	const list = spawnSync("xcrun", ["simctl", "list", "devices", "-j"], {
		encoding: "utf8",
	});
	if (list.status !== 0) throw new Error(`simctl list failed: ${list.stderr}`);
	return JSON.parse(list.stdout).devices;
}

function listPhysicalDevices() {
	const out = join(mkdtempSync(join(tmpdir(), "devbuild-ios-")), "devices.json");
	const r = spawnSync(
		"xcrun",
		["devicectl", "list", "devices", "--json-output", out],
		{ encoding: "utf8" },
	);
	if (r.status !== 0) throw new Error(`devicectl list failed: ${r.stderr}`);
	return JSON.parse(readFileSync(out, "utf8"));
}

/** The simulator or iPhone to build for, from `--device`. */
function resolveTarget(device) {
	if (device === undefined)
		return { ...pickSimulator(listSimulators()), physical: false };
	const sim = device ? pickSimulator(listSimulators(), device) : undefined;
	if (sim) return { ...sim, physical: false };
	return { ...pickPhysicalDevice(listPhysicalDevices(), device), physical: true };
}

function main() {
	const { device, port, configuration, rest } = parseArgs(
		process.argv.slice(2),
	);
	// pod install (prebuild) crashes on a non-UTF-8 locale (docs/runbooks/mobile-releases.md).
	const env = { ...process.env, LANG: "en_US.UTF-8", LC_ALL: "en_US.UTF-8" };

	run("pnpm", ["exec", "expo", "prebuild", "--platform", "ios"], { env });
	const workspace = workspaceName();
	if (!workspace)
		throw new Error(`no single .xcworkspace in ${iosDir} after prebuild`);
	const scheme = workspace.replace(/\.xcworkspace$/, "");

	const target = resolveTarget(device);
	console.log(
		`devbuild:ios: building ${scheme} (${configuration}) for ${target.name} (${target.udid})`,
	);

	const xcodeArgs = [
		"-workspace",
		workspace,
		"-scheme",
		scheme,
		"-configuration",
		configuration,
		"-destination",
		`id=${target.udid}`,
	];
	// An iPhone needs signing: the team set in Xcode, with profiles made on demand.
	const signing = target.physical
		? ["-allowProvisioningUpdates", "-allowProvisioningDeviceRegistration"]
		: [];
	run(
		"xcodebuild",
		[
			...xcodeArgs,
			...signing,
			"COMPILER_INDEX_STORE_ENABLE=NO",
			"-quiet",
			"build",
		],
		{
			cwd: iosDir,
			// Like expo run:ios: never let the build script start its own Metro.
			env: {
				...env,
				RCT_NO_LAUNCH_PACKAGER: "true",
				...(port ? { RCT_METRO_PORT: port } : {}),
			},
		},
	);

	const settings = spawnSync(
		"xcodebuild",
		[...xcodeArgs, "-showBuildSettings", "-json"],
		{
			cwd: iosDir,
			encoding: "utf8",
			maxBuffer: 256 * 1024 * 1024,
		},
	);
	if (settings.status !== 0)
		throw new Error(`xcodebuild -showBuildSettings failed: ${settings.stderr}`);
	const app = phoneAppPath(JSON.parse(settings.stdout));
	if (!existsSync(join(app, "Info.plist")))
		throw new Error(`built app not found at ${app}`);
	console.log(`devbuild:ios: installing ${app}`);

	run(
		"pnpm",
		[
			"exec",
			"expo",
			"run:ios",
			"--binary",
			app,
			"--device",
			target.udid,
			"--configuration",
			configuration,
			...rest,
		],
		{ env },
	);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	try {
		main();
	} catch (error) {
		console.error(`devbuild:ios: ${error.message}`);
		process.exit(1);
	}
}
