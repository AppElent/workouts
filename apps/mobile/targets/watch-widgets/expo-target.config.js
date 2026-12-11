/**
 * The Foundry watch app's complications (APP-1183,
 * `designs/watch/watch_final.md` › Complications and Smart Stack): a WidgetKit
 * extension embedded in the watch app (`targets/watch/`).
 * `@bacons/apple-targets` links this folder into the Xcode project at prebuild.
 *
 * Variant-aware like the watch app: the bundle ID is the watch app's plus
 * `.widgets` (`com.appelent.foundry.dev.watchkitapp.widgets`, …), and its
 * build number comes from the app (`plugins/with-extension-versions.js`). It
 * compiles `targets/watch-core/` with the watch app (`plugins/with-watch-core.js`).
 *
 * The complications make no network call and never see the device key: they
 * draw the copy the watch app writes to the variant's app group,
 * `group.<phone app>`, which both targets grant.
 */

/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => ({
	type: "watch-widget",
	// The Xcode target's name. EAS finds a target's credentials by its
	// sanitized product name, so it keeps to letters and digits: a hyphen
	// failed every Gather build (APP-1102).
	name: "watchwidgets",
	displayName: config.name,
	bundleIdentifier: ".watchkitapp.widgets",
	deploymentTarget: "11.0",
	frameworks: ["SwiftUI", "WidgetKit"],
	entitlements: {
		"com.apple.security.application-groups": [
			`group.${config.ios.bundleIdentifier}`,
		],
	},
});
