/**
 * Foundry on the Apple Watch (APP-1178, design `designs/watch/watch_final.md`):
 * a SwiftUI watchOS 11 app, the companion of the iPhone app.
 * `@bacons/apple-targets` links this folder into the Xcode project at prebuild;
 * nothing here is generated except the icon set (below).
 *
 * Variant-aware like the `expo-widgets` target (`app.config.ts`): the bundle ID
 * is the app's plus `.watchkitapp` (`com.appelent.foundry.dev.watchkitapp`, …),
 * its name is the app's, and the plugin sets `WKCompanionAppBundleIdentifier`
 * to the variant's app, so each variant's watch app pairs only with its own
 * phone app. It joins the variant's app group `group.${id}`, beside the Live
 * Activity extension. Its build number comes from the app
 * (`plugins/with-extension-versions.js`, APP-464).
 *
 * Its icon is the variant's phone icon (APP-1100), from which the plugin writes
 * `Assets.xcassets/AppIcon.appiconset` here at prebuild (git-ignored). The
 * plugin resolves `icon` against this folder, not the project root, so the
 * app's `./assets/…` path is rebased two levels up.
 *
 * `targets/watch-core/` is the Foundation-only core, shared with the
 * complications (`targets/watch-widgets/`) through `plugins/with-watch-core.js`.
 * Its unit tests run on the Mac as a Swift package (`targets/Package.swift`,
 * `pnpm --filter @foundry/mobile watch:test`).
 */
const path = require("node:path");

/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => ({
	type: "watch",
	name: "watch",
	displayName: config.name,
	icon: path.posix.join("../..", config.icon),
	bundleIdentifier: ".watchkitapp",
	deploymentTarget: "11.0",
	frameworks: ["SwiftUI", "WatchConnectivity", "WidgetKit", "Security"],
	entitlements: {
		"com.apple.security.application-groups": [
			`group.${config.ios.bundleIdentifier}`,
		],
	},
});
