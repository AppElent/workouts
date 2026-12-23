/**
 * One identity per EAS profile, so production, preview and development builds
 * install side by side. `app.json` holds everything shared; this file swaps the
 * per-variant name, scheme, bundle ID, package and icons, and fills in the
 * values that have a source elsewhere: colours from the theme palette and the
 * permission prompts from `locales/en.json` (iOS reads the localized copies
 * from `expo.locales`).
 *
 * `APP_VARIANT` is set per profile in `eas.json` and per channel by
 * `scripts/publish-update.mjs`. Unset means a local development build, so a
 * local run never replaces the App Store install.
 */
import type { ConfigContext, ExpoConfig } from "expo/config";
import permissions from "./locales/en.json";
import { JOIN_LINK_HOST } from "./src/features/training/hosted/join-link.ts";
import { darkColors, lightColors } from "./src/theme/palette.ts";

type AppVariant = "development" | "preview" | "production";

/**
 * The Apple Developer team that signs every variant (the same account as
 * Gather). `public/.well-known/apple-app-site-association` names it in front
 * of each bundle ID; keep the two in step.
 */
export const APPLE_TEAM_ID = "D8AMB5N29A";

const VARIANTS = {
	production: { suffix: "", name: "Foundry", scheme: "foundry", icon: "" },
	preview: {
		suffix: ".preview",
		name: "Foundry Preview",
		scheme: "foundry-preview",
		icon: "-preview",
	},
	development: {
		suffix: ".dev",
		name: "Foundry Dev",
		scheme: "foundry-dev",
		icon: "-dev",
	},
} as const satisfies Record<AppVariant, object>;

function variantOf(value = process.env.APP_VARIANT): AppVariant {
	if (!value) return "development";
	if (value in VARIANTS) return value as AppVariant;
	throw new Error(`Unknown APP_VARIANT "${value}"`);
}

/** Options for plugins that `app.json` lists by name only. */
const PLUGIN_OPTIONS: Record<string, object> = {
	"expo-camera": {
		cameraPermission: permissions.NSCameraUsageDescription,
		microphonePermission: false,
		recordAudioAndroid: false,
	},
	"expo-image-picker": {
		photosPermission: permissions.NSPhotoLibraryUsageDescription,
		cameraPermission: permissions.NSCameraUsageDescription,
		microphonePermission: false,
	},
	// Read only (ADR 0019): no write prompt and no background delivery. The
	// entitlement goes to the phone app only; the watch target has its own.
	"@kingstinct/react-native-healthkit": {
		NSHealthShareUsageDescription: permissions.NSHealthShareUsageDescription,
		// Apple checks for the SDK’s write APIs even when we request only reads.
		NSHealthUpdateUsageDescription: permissions.NSHealthUpdateUsageDescription,
		background: false,
	},
	"expo-notifications": { color: darkColors.accentFill },
	"expo-splash-screen": {
		backgroundColor: lightColors.bg,
		dark: { backgroundColor: darkColors.bg },
	},
};

export default ({ config }: ConfigContext): ExpoConfig => {
	const variant = variantOf();
	const { suffix, name, scheme, icon } = VARIANTS[variant];
	const id = `com.appelent.foundry${suffix}`;
	// Hosted-workout join links (`https://foundry.appelent.nl/join/<token>`)
	// open the installed app on iOS, in Production and Preview only: a local
	// development build never claims real links. The site file that verifies
	// the claim is `public/.well-known/apple-app-site-association`, which also
	// shares the site's saved passwords with the app (webcredentials, APP-95).
	// Android claims nothing yet (APP-261).
	const claimsJoinLinks = variant !== "development";
	return {
		...config,
		name,
		slug: "foundry",
		scheme,
		icon: `./assets/icon${icon}.png`,
		backgroundColor: lightColors.bg,
		plugins: config.plugins?.map((plugin) => {
			// The Live Activity extension and its app group follow the variant's ID.
			if (plugin === "expo-widgets")
				return [
					plugin,
					{
						bundleIdentifier: `${id}.ExpoWidgetsTarget`,
						groupIdentifier: `group.${id}`,
					},
				];
			return typeof plugin === "string" && plugin in PLUGIN_OPTIONS
				? [plugin, PLUGIN_OPTIONS[plugin]]
				: plugin;
		}),
		ios: {
			...config.ios,
			bundleIdentifier: id,
			appleTeamId: APPLE_TEAM_ID,
			...(claimsJoinLinks
				? {
						associatedDomains: [
							`applinks:${JOIN_LINK_HOST}`,
							`webcredentials:${JOIN_LINK_HOST}`,
						],
					}
				: {}),
		},
		android: {
			...config.android,
			package: id,
			backgroundColor: lightColors.bg,
			adaptiveIcon: {
				...config.android?.adaptiveIcon,
				backgroundColor: darkColors.bg,
				foregroundImage: `./assets/adaptive-icon${icon}.png`,
			},
		},
		extra: { ...config.extra, appVariant: variant },
	};
};
