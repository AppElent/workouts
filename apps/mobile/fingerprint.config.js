const { SourceSkips } = require("expo/fingerprint");

// Keep Expo's default `balanced` preset, and also ignore package.json scripts:
// they never reach the native binary, and editing one would otherwise strand
// installed builds from OTA updates. `sourceSkips` replaces the preset's
// skips, so they are repeated here. Revisit if an `eas-build-*` hook script
// ever changes the native build.
//
// `@bacons/apple-targets` links `targets/*` into the Xcode project at
// prebuild. Expo's own config-plugin source does not reliably cover their
// Swift, and a Swift-only edit that kept the runtime version would let an
// update reach a build with other native code (APP-659, APP-1178). So the
// whole folder is an explicit source, except the Mac-only Swift package that tests the watch's core
// (`targets/Package.swift`, `targets/watch-core-tests/`) and its build
// output, which never ship. `extraSources` cannot be scoped to iOS, so a
// watch-only change also gives Android a new runtime version.
/** @type {import('expo/fingerprint').Config} */
module.exports = {
	preset: "balanced",
	sourceSkips:
		SourceSkips.PackageJsonAndroidAndIosScriptsIfNotContainRun |
		SourceSkips.ExpoConfigVersions |
		SourceSkips.ExpoConfigRuntimeVersionIfString |
		SourceSkips.EasJson |
		SourceSkips.Easignore |
		SourceSkips.AutolinkingConfigPaths |
		SourceSkips.PackageJsonScriptsAll,
	extraSources: [
		{ type: "dir", filePath: "targets", reasons: ["apple-targets"] },
	],
	ignorePaths: [
		"targets/Package.swift",
		"targets/watch-core-tests/**",
		"targets/.build/**",
		"targets/.swiftpm/**",
		// Generated at prebuild from the target's `icon` (APP-1100); the source icon is fingerprinted already.
		"targets/*/Assets.xcassets/AppIcon.appiconset/**",
	],
};
