// @vitest-environment node
// Runs in the root Vitest suite's `scripts` project (`pnpm test`); the rest of
// apps/mobile is Jest's.
import { describe, expect, it } from "vitest";
import {
	parseArgs,
	phoneAppPath,
	pickPhysicalDevice,
	pickSimulator,
} from "./devbuild-ios.mjs";

const PRODUCTS = "/DerivedData/FoundryDev-abc/Build/Products";

/** One `xcodebuild -showBuildSettings -json` entry. */
function target(name, platform, wrapper) {
	return {
		target: name,
		buildSettings: {
			FULL_PRODUCT_NAME: `${name}.${wrapper}`,
			PLATFORM_NAME: platform,
			TARGET_BUILD_DIR: `${PRODUCTS}/Debug-${platform}`,
			WRAPPER_EXTENSION: wrapper,
		},
	};
}

describe("phoneAppPath", () => {
	it("picks the phone app in Debug-iphonesimulator over the watch app in Debug-watchsimulator (APP-1305)", () => {
		const entries = [
			target("FoundryDev", "iphonesimulator", "app"),
			target("watch", "watchsimulator", "app"),
			target("widgets", "iphonesimulator", "appex"),
		];
		expect(phoneAppPath(entries)).toBe(
			`${PRODUCTS}/Debug-iphonesimulator/FoundryDev.app`,
		);
	});

	it("picks the phone app for an iPhone over Debug-watchos", () => {
		const entries = [
			target("watch", "watchos", "app"),
			target("FoundryDev", "iphoneos", "app"),
		];
		expect(phoneAppPath(entries)).toBe(
			`${PRODUCTS}/Debug-iphoneos/FoundryDev.app`,
		);
	});

	it("fails when no iOS app target is listed", () => {
		expect(() =>
			phoneAppPath([target("watch", "watchsimulator", "app")]),
		).toThrow(/found 0/);
	});
});

describe("parseArgs", () => {
	it("takes the device and configuration and passes the rest to expo", () => {
		expect(
			parseArgs(["--device", "iPhone 17", "--no-bundler", "--port=8091"]),
		).toEqual({
			device: "iPhone 17",
			port: "8091",
			configuration: "Debug",
			rest: ["--no-bundler", "--port", "8091"],
		});
		expect(
			parseArgs(["-d", "ABC", "--configuration", "Release"]),
		).toMatchObject({ device: "ABC", configuration: "Release", rest: [] });
	});

	it("reads a bare --device as the connected iPhone, as the runbook documents", () => {
		expect(parseArgs(["--device"]).device).toBe("");
		expect(parseArgs(["--device", "--port", "8084"])).toMatchObject({
			device: "",
			port: "8084",
		});
		expect(parseArgs([]).device).toBeUndefined();
	});

	it("refuses --binary, which skips the build", () => {
		expect(() => parseArgs(["--binary", "x.app"])).toThrow(/--binary/);
	});
});

describe("pickSimulator", () => {
	const devices = {
		"com.apple.CoreSimulator.SimRuntime.watchOS-27-0": [
			{ name: "Apple Watch", udid: "W", state: "Booted", isAvailable: true },
		],
		"com.apple.CoreSimulator.SimRuntime.iOS-27-0": [
			{ name: "iPad Pro", udid: "P", state: "Booted", isAvailable: true },
			{ name: "iPhone 17 Pro", udid: "A", state: "Shutdown", isAvailable: true },
			{ name: "iPhone 17", udid: "B", state: "Booted", isAvailable: true },
			{ name: "iPhone Air", udid: "C", state: "Booted", isAvailable: false },
		],
	};

	it("prefers a booted iPhone, never a watch or iPad", () => {
		expect(pickSimulator(devices).udid).toBe("B");
	});

	it("finds a named or UDID simulator, and none for a watch", () => {
		expect(pickSimulator(devices, "iPhone 17 Pro").udid).toBe("A");
		expect(pickSimulator(devices, "P").udid).toBe("P");
		expect(pickSimulator(devices, "W")).toBeUndefined();
	});

	it("falls back to the first available iPhone", () => {
		const shutdown = {
			"iOS-27-0": [
				{ name: "iPhone 17 Pro", udid: "A", state: "Shutdown", isAvailable: true },
			],
		};
		expect(pickSimulator(shutdown).udid).toBe("A");
	});
});

describe("pickPhysicalDevice", () => {
	const device = (name, udid, platform, reality, tunnelState) => ({
		deviceProperties: { name },
		hardwareProperties: { udid, platform, reality },
		connectionProperties: { pairingState: "paired", tunnelState },
	});
	const json = (...devices) => ({ result: { devices } });
	const phone = device("Eric's iPhone", "I1", "iOS", "physical", "disconnected");
	const watch = device("Eric's Watch", "W1", "watchOS", "physical", "connected");
	const sim = device("iPhone 17", "S1", "iOS", "simulated", "connected");

	it("takes the only paired iPhone for a bare --device", () => {
		expect(pickPhysicalDevice(json(phone, watch, sim), "")).toEqual({
			name: "Eric's iPhone",
			udid: "I1",
		});
	});

	it("finds an iPhone by name or UDID", () => {
		expect(pickPhysicalDevice(json(phone), "I1").name).toBe("Eric's iPhone");
		expect(() => pickPhysicalDevice(json(phone), "nope")).toThrow(/nope/);
	});

	it("asks for a name when none or several iPhones are paired", () => {
		const other = device("Test iPhone", "I2", "iOS", "physical", "connected");
		expect(() => pickPhysicalDevice(json(phone, other), "")).toThrow(/found 2/);
		const gone = device("Old iPhone", "I3", "iOS", "physical", "unavailable");
		expect(() => pickPhysicalDevice(json(gone, watch), "")).toThrow(/found 0/);
	});
});
