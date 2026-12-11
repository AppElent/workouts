/**
 * The watch target per variant (APP-1178): bundle ID, app group, icon and
 * minimum watchOS, read from the same functions prebuild runs. And the
 * runtime fingerprint hashes `targets/`, so a Swift-only change asks for a new
 * build instead of an OTA (APP-659).
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { ExpoConfig } from "expo/config";
import appConfig from "../../../app.config";
import appJson from "../../../app.json";

type WatchTarget = {
	type: string;
	icon: string;
	bundleIdentifier: string;
	deploymentTarget: string;
	entitlements: Record<string, string[]>;
};
const watchTarget: (
	config: ExpoConfig,
) => WatchTarget = require("../../../targets/watch/expo-target.config.js");
const widgetTarget: (config: ExpoConfig) => Omit<WatchTarget, "icon"> & {
	name: string;
} = require("../../../targets/watch-widgets/expo-target.config.js");
const fingerprint: {
	extraSources?: { type: string; filePath: string }[];
	ignorePaths?: string[];
} = require("../../../fingerprint.config.js");

const projectRoot = path.resolve(__dirname, "../../..");

function configFor(variant: string): ExpoConfig {
	const previous = process.env.APP_VARIANT;
	process.env.APP_VARIANT = variant;
	try {
		return appConfig({ config: appJson.expo } as unknown as Parameters<
			typeof appConfig
		>[0]);
	} finally {
		process.env.APP_VARIANT = previous;
	}
}

describe("watch target", () => {
	it.each([
		["production", "com.appelent.foundry", "icon.png"],
		["preview", "com.appelent.foundry.preview", "icon-preview.png"],
		["development", "com.appelent.foundry.dev", "icon-dev.png"],
	])(
		"%s: watchOS 11, the variant's app group and icon",
		(variant, id, icon) => {
			const config = configFor(variant);
			expect(config.ios?.bundleIdentifier).toBe(id);
			const target = watchTarget(config);
			expect(target.type).toBe("watch");
			expect(target.deploymentTarget).toBe("11.0");
			// Appended to the app's ID by the plugin: `${id}.watchkitapp`.
			expect(target.bundleIdentifier).toBe(".watchkitapp");
			expect(
				target.entitlements["com.apple.security.application-groups"],
			).toEqual([`group.${id}`]);
			// The same group as the Live Activity extension.
			expect(config.plugins).toContainEqual([
				"expo-widgets",
				expect.objectContaining({ groupIdentifier: `group.${id}` }),
			]);
			// The plugin resolves the icon against the target folder.
			expect(target.icon).toBe(`../../assets/${icon}`);
			expect(
				existsSync(path.join(projectRoot, "targets/watch", target.icon)),
			).toBe(true);
		},
	);

	it.each([
		["production", "com.appelent.foundry"],
		["preview", "com.appelent.foundry.preview"],
		["development", "com.appelent.foundry.dev"],
	])("%s: the complications share the watch app's group", (variant, id) => {
		const config = configFor(variant);
		const target = widgetTarget(config);
		expect(target.type).toBe("watch-widget");
		expect(target.deploymentTarget).toBe("11.0");
		// Appended to the app's ID by the plugin, so one per variant.
		expect(`${config.ios?.bundleIdentifier}${target.bundleIdentifier}`).toBe(
			`${id}.watchkitapp.widgets`,
		);
		// Another group builds fine and leaves every complication empty.
		expect(target.entitlements).toEqual(watchTarget(config).entitlements);
		// EAS looks credentials up by the sanitized name: letters and digits only.
		expect(target.name).toMatch(/^[A-Za-z0-9]+$/);
	});

	it("opens the watch app from the session's Live Activity", () => {
		// Renamed in expo-widgets, a tap would only offer "Open on iPhone".
		const widgets = path.dirname(require.resolve("expo-widgets/package.json"));
		const swift = readFileSync(
			path.join(widgets, "ios/Widgets/WidgetLiveActivity.swift"),
			"utf8",
		);
		const type = /struct (\w+): ActivityAttributes/.exec(swift)?.[1];
		const plist = readFileSync(
			path.join(projectRoot, "targets/watch/Info.plist"),
			"utf8",
		);
		expect(type).toBeDefined();
		expect(plist).toMatch(
			new RegExp(
				`<key>WKSupportsLiveActivityLaunchAttributeTypes</key>\\s*<array>\\s*<string>${type}</string>`,
			),
		);
	});

	it("registers the targets plugin and the build-number sync after expo-widgets", () => {
		const names = (appJson.expo.plugins as unknown[]).map((plugin) =>
			Array.isArray(plugin) ? plugin[0] : plugin,
		);
		const widgets = names.indexOf("expo-widgets");
		expect(names.indexOf("@bacons/apple-targets")).toBeGreaterThan(widgets);
		expect(names.indexOf("./plugins/with-extension-versions")).toBeGreaterThan(
			names.indexOf("@bacons/apple-targets"),
		);
		// After the targets exist.
		expect(names.indexOf("./plugins/with-watch-core")).toBeGreaterThan(
			names.indexOf("@bacons/apple-targets"),
		);
	});

	it("puts the Apple targets in the runtime fingerprint", () => {
		expect(fingerprint.extraSources).toContainEqual(
			expect.objectContaining({ type: "dir", filePath: "targets" }),
		);
		// The Mac-only test package never ships, so it must not strand builds.
		expect(fingerprint.ignorePaths).toContain("targets/watch-core-tests/**");
	});
});

describe("simulator build archive", () => {
	it("keeps the standalone watch app out of the iPhone simulator archive", () => {
		// EAS's default `*simulator/*.app` also matches Debug-watchsimulator/watch.app,
		// which the e2e job would then try to install on an iPhone.
		const eas = require("../../../eas.json");
		expect(eas.build["development-simulator"].ios.applicationArchivePath).toBe(
			"ios/build/Build/Products/*-iphonesimulator/*.app",
		);
	});
});
