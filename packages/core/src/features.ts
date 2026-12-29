// Foundry's platform feature list (platform-parity standard, decided in
// docs/adr/0017-mobile-leads-web-shares.md). Pure data: no imports, so it runs
// on web, Worker, Convex, and Hermes. scripts/feature-manifest.test.ts fails
// when a web or mobile route is missing here or a pattern matches no route.

export type Platform = "web" | "mobile";

/**
 * parity: on both platforms. exclusive: on one platform by design.
 * pending-port: meant for both platforms (or for targetPlatforms), not on all
 * of them yet.
 */
export type FeatureStatus = "parity" | "exclusive" | "pending-port";

/**
 * floor: required on both platforms (sign-in, account, export, deletion, ...).
 * share-target: someone without the app may open it from a link.
 * product: everything else.
 */
export type FeatureKind = "floor" | "share-target" | "product";

export interface Feature {
	/** Stable kebab-case id. */
	readonly id: string;
	readonly kind: FeatureKind;
	readonly status: FeatureStatus;
	/** Platforms that ship the feature today. */
	readonly platforms: readonly Platform[];
	/**
	 * pending-port only: the platforms the feature is meant for, when not both
	 * (a reduced floor in the parity ADR). Defaults to both.
	 */
	readonly targetPlatforms?: readonly Platform[];
	/** Why the feature is not on both platforms. Required unless status is "parity". */
	readonly reason?: string;
	/** Web layout. Defaults to "responsive"; "large-screen" needs layoutReason. */
	readonly layout?: "responsive" | "large-screen";
	readonly layoutReason?: string;
	/**
	 * Route files owned by the feature, relative to each platform's route root
	 * and without extension. `*` matches within one path segment, `**` across
	 * segments: "recipes/**", "(app)/(tabs)/settings/*".
	 */
	readonly routes: {
		readonly web?: readonly string[];
		readonly mobile?: readonly string[];
	};
}

/**
 * Hosted Workouts are parked (APP-437): the web and the phone app hide every
 * entry and show a paused state on their routes and join links. The code, the
 * Convex functions, and the data stay. Flip to `true` to bring them back;
 * docs/adr/0018-park-hosted-workouts.md lists the full steps.
 */
export const HOSTED_WORKOUTS_ENABLED: boolean = false;

export const defineFeatures = <const T extends readonly Feature[]>(
	features: T,
): T => features;

const ADR = "docs/adr/0017-mobile-leads-web-shares.md";

export const FEATURES = defineFeatures([
	// Floor: required on both platforms (docs/adr/0017-mobile-leads-web-shares.md).
	{
		id: "sign-in",
		kind: "floor",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: {
			web: ["sign-in", "sign-up", "sso-callback"],
			mobile: [
				"(auth)/sign-in",
				"(auth)/sign-in-code",
				"(auth)/sign-in-second-factor",
				"(auth)/sign-up",
				"(auth)/verify-email",
			],
		},
	},
	{
		id: "password-reset",
		kind: "floor",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: {
			web: ["forgot-password"],
			mobile: ["(auth)/forgot-password", "(auth)/reset-password"],
		},
	},
	{
		id: "password-change",
		kind: "floor",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: { mobile: ["(app)/change-password"] },
	},
	{
		id: "account-profile",
		kind: "floor",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: {
			web: ["_app/_authed/account/index"],
			mobile: ["(app)/(coach)/profile/index", "(app)/account"],
		},
	},
	{
		// Both platforms read appelent.nl's release feed (APP-1954).
		id: "whats-new",
		kind: "product",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: {
			web: ["_app/_authed/account/whats-new"],
			mobile: ["(app)/whats-new", "(app)/whats-new-release"],
		},
	},
	{
		// Both platforms delete through account.deleteData and Clerk self-deletion.
		id: "account-deletion",
		kind: "floor",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: {},
	},
	{
		// Both platforms export every personal table through exportData.personalPage.
		id: "data-export",
		kind: "floor",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: {},
	},
	{
		id: "language",
		kind: "floor",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: { mobile: ["(app)/language"] },
	},
	{
		id: "theme",
		kind: "floor",
		status: "pending-port",
		platforms: ["mobile"],
		reason: "The web has one dark theme and no theme choice (APP-39).",
		routes: { mobile: ["(app)/appearance"] },
	},
	{
		// The web and the phone app link to the shared policy on appelent.nl
		// (APP-630); the web's old /privacy answers 301 there from src/server.ts.
		id: "privacy",
		kind: "floor",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: {},
	},

	// Share target: the hosted-workout join link opens the app when installed
	// (APP-36), else the web, which works in a phone browser. Parked while
	// HOSTED_WORKOUTS_ENABLED is false: the routes stay and show a paused state.
	{
		id: "hosted-workout-join",
		kind: "share-target",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: { web: ["_app/join/$token"], mobile: ["(app)/join/*"] },
	},

	// Product: shared training screens.
	{
		id: "dashboard",
		kind: "product",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: {
			web: ["_app/_authed/dashboard/index"],
			mobile: ["(app)/(coach)/(home)/index"],
		},
	},
	{
		id: "strength-sessions",
		kind: "product",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: {
			web: ["_app/_authed/log/*", "_app/_authed/train/*"],
			mobile: [
				"(app)/(coach)/train/index",
				"(app)/start-activity/index",
				"(app)/session",
				"(app)/session-group",
				"(app)/session-manual",
				"(app)/set-editor/*",
				"(app)/summary",
				"(app)/activity-history",
			],
		},
	},
	{
		id: "routines",
		kind: "product",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: {
			web: ["_app/_authed/routines/index"],
			// The phone edits the rotation on its own screen (APP-1224); the web
			// edits it in a dialog on Train (APP-2210), so it has no route.
			mobile: ["(app)/routine-editor", "(app)/rotation-editor"],
		},
	},
	{
		// Editing and deleting WODs and WOD Results is mobile-only; the web creates and logs.
		id: "wods",
		kind: "product",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: {
			web: ["_app/_authed/wods/*"],
			mobile: [
				"(app)/wods",
				"(app)/wod/*",
				"(app)/wod-editor",
				"(app)/start-activity/wods",
				"(app)/start-activity/wod/*",
				"(app)/start-activity/wod-editor",
			],
		},
	},
	{
		// Editing an exercise and Train now (APP-871) are mobile-only; the web
		// creates and removes.
		id: "exercises",
		kind: "product",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: {
			web: ["_app/exercises/*"],
			mobile: [
				"(app)/exercises",
				"(app)/exercise/*",
				"(app)/exercise-sheet/*",
				"(app)/exercise-new",
			],
		},
	},
	{
		// Body metrics live on both progress screens.
		id: "progress",
		kind: "product",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: {
			web: ["_app/_authed/progress/index"],
			mobile: [
				"(app)/(coach)/progress/index",
				"(app)/(coach)/progress/exercises",
				"(app)/(coach)/progress/body",
			],
		},
	},
	{
		// Run the hosted workout: open, close, leaderboard, delete. Parked while
		// HOSTED_WORKOUTS_ENABLED is false.
		id: "hosted-workout-hosting",
		kind: "product",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: {
			web: [
				"_app/_authed/hosted-workouts/index",
				"_app/_authed/hosted-workouts/$id",
			],
			mobile: ["(app)/hosted", "(app)/hosted/*"],
		},
	},

	// Product: web by design.
	{
		// Parked while HOSTED_WORKOUTS_ENABLED is false.
		id: "hosted-workout-authoring",
		kind: "product",
		status: "exclusive",
		platforms: ["web"],
		reason: `Sharing goal: every WOD needs four scaling levels, which is desk work before a class (${ADR}).`,
		routes: {
			web: [
				"_app/_authed/hosted-workouts/new",
				"_app/_authed/hosted-workouts/edit.$id",
			],
		},
	},
	{
		id: "mcp",
		kind: "product",
		status: "exclusive",
		platforms: ["web"],
		reason: `Integration goal: the MCP server and its OAuth discovery live on the web origin (${ADR}).`,
		routes: { web: ["mcp", "[.]well-known/$"] },
	},
	{
		id: "landing",
		kind: "product",
		status: "exclusive",
		platforms: ["web"],
		reason: `The public entry for visitors and shared links; the app opens on the signed-in home (${ADR}).`,
		routes: { web: ["index"] },
	},

	// Product: mobile by design (phone goal).
	{
		// The read-only Krachtprofiel outside a session (APP-393). Inside a session
		// it is part of the set editor (strength-sessions, `set-editor/*`).
		id: "strength-profile",
		kind: "product",
		status: "exclusive",
		platforms: ["mobile"],
		reason: `Phone goal: references and percentages are read while you train; the web keeps its existing training screens without a Krachtprofiel and gets no new training features (${ADR}).`,
		routes: { mobile: ["(app)/strength-profile"] },
	},
	{
		id: "nutrition",
		kind: "product",
		status: "exclusive",
		platforms: ["mobile"],
		reason: `Phone goal: the Diary, Goals, food library, Combos, photos and AI assistance are logged where you eat; only the Weekly Check-in also shows on the web dashboard (APP-2238) (${ADR}).`,
		routes: {
			mobile: [
				"(app)/(coach)/nutrition/index",
				"(app)/nutrition-*",
				"(app)/nutrition-combo/*",
				"(app)/personal-food-new",
				"(app)/personal-food/*",
			],
		},
	},
	{
		id: "personal-measures",
		kind: "product",
		status: "exclusive",
		platforms: ["mobile"],
		reason: `Phone goal: Personal Measures serve nutrition logging on the phone (${ADR}).`,
		routes: { mobile: ["(app)/personal-measures"] },
	},
	{
		id: "apple-watch",
		kind: "product",
		status: "exclusive",
		platforms: ["mobile"],
		reason:
			"An Apple Watch pairs with the iPhone through WatchConnectivity; there is no watch to pair on the web (APP-1180).",
		routes: { mobile: ["(app)/apple-watch"] },
	},
	{
		id: "apple-health",
		kind: "product",
		status: "exclusive",
		platforms: ["mobile"],
		reason:
			"Apple Health is read on the iPhone through HealthKit; the web and Android show imported data but cannot read Health (ADR 0019, APP-1812).",
		routes: { mobile: ["(app)/apple-health", "(app)/apple-health-review"] },
	},
	{
		id: "endurance",
		kind: "product",
		status: "exclusive",
		platforms: ["mobile"],
		reason: `Phone goal: runs and rides are logged and edited where you train (${ADR}).`,
		routes: {
			mobile: [
				"(app)/start-activity/endurance",
				"(app)/endurance-editor",
				"(app)/endurance-goal",
				"(app)/endurance/*",
				"(app)/(coach)/progress/running",
				"(app)/(coach)/progress/cycling",
			],
		},
	},
	{
		id: "first-run",
		kind: "product",
		status: "exclusive",
		platforms: ["mobile"],
		reason: `Phone goal: first-run setup prepares an empty account for training on the phone (${ADR}).`,
		routes: { mobile: ["(app)/first-run"] },
	},
	{
		id: "local-database",
		kind: "product",
		status: "exclusive",
		platforms: ["mobile"],
		reason: `Phone goal: inspects and clears the app's on-device caches (${ADR}).`,
		routes: { mobile: ["(app)/local-database"] },
	},
]);
