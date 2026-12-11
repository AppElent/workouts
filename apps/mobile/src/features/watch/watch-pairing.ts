/**
 * Pairing the Foundry watch app (APP-1180, `docs/contracts/watch-api.md`).
 *
 * Once someone is signed in and an Apple Watch with Foundry on it is paired
 * with this phone, the phone asks Convex for a device key (`watch.pair`) and
 * hands it to the watch as the WatchConnectivity application context, with
 * the watch's settings from Profile › Apple Watch. The key, the device id and
 * the session it was made for stay in this phone's SecureStore, so a launch
 * sends the same pairing again instead of making a new one. On sign-out the
 * phone tells Convex first (`watch.forgetSession`), then the watch
 * (`{ unpaired: true }`). Ontkoppelen revokes the key and keeps the watch
 * unpaired until "Opnieuw koppelen".
 *
 * The key is never logged.
 */

import { useAuth } from "@clerk/expo";
import { DEFAULT_REST_SECONDS } from "@foundry/core";
// biome-ignore lint/style/noRestrictedImports: this hook runs in the root layout, above the query cache provider, and must outlive sign-in.
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { randomUUID } from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { useEffect, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import {
	addWatchStateListener,
	getWatchState,
	updateWatchContext,
	type WatchState,
} from "../../../modules/watch-connectivity";
import { api } from "../../convex/api";
import { onChange } from "../../convex/changes";
import type { Locale } from "../../i18n";
import {
	convexSiteUrl,
	isDeviceKey,
	type WatchModule,
	watchContext,
	watchUnpairedContext,
} from "./watch-context";

const PAIRING = "foundry.watch.pairing";
const INSTALL_ID = "foundry.watch.installId";
const SETTINGS = "foundry.watch.settings";

/** A pairing younger than this is not doubted when `devices` lacks it yet. */
const FRESH_MS = 60_000;
/** Convex holds a mutation while offline; a handoff must not wait on it. */
const CALL_TIMEOUT_MS = 15_000;
/** Writes this close together reach the watch as one nudge. */
const NUDGE_MS = 3_000;
/** Writes that change nothing the watch shows. */
const NOT_ON_WATCH = new Set([
	"watch",
	"nutritionDrafts",
	"nutritionFoodPhotos",
]);

export type StoredPairing = {
	userId: string;
	sessionId: string;
	deviceId: string;
	key: string;
	siteUrl: string;
	pairedAt: number;
};

export type WatchSettings = {
	modules: WatchModule[];
	restTap: boolean;
	/** Ontkoppelen was chosen: stay unpaired until "Opnieuw koppelen". */
	unpaired: boolean;
};

export const DEFAULT_WATCH_SETTINGS: WatchSettings = {
	modules: ["training", "today"],
	restTap: true,
	unpaired: false,
};

export type PairWatch = (args: {
	installId: string;
	sessionId: string;
}) => Promise<{ deviceId: string; key: string; siteUrl: string }>;

// -- The local store ----------------------------------------------------------

type Snapshot = {
	loaded: boolean;
	settings: WatchSettings;
	/** The paired device, without its key. */
	deviceId: string | null;
};

let snapshot: Snapshot = {
	loaded: false,
	settings: DEFAULT_WATCH_SETTINGS,
	deviceId: null,
};
const listeners = new Set<() => void>();

function publish(next: Partial<Snapshot>) {
	snapshot = { ...snapshot, ...next };
	for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

function isPairing(value: unknown): value is StoredPairing {
	if (!value || typeof value !== "object") return false;
	const pairing = value as Record<string, unknown>;
	return (
		typeof pairing.userId === "string" &&
		typeof pairing.sessionId === "string" &&
		typeof pairing.deviceId === "string" &&
		isDeviceKey(pairing.key as string) &&
		typeof pairing.siteUrl === "string" &&
		typeof pairing.pairedAt === "number"
	);
}

function parse(raw: string | null): unknown {
	if (!raw) return null;
	try {
		return JSON.parse(raw);
	} catch {
		return null;
	}
}

export async function readPairing(): Promise<StoredPairing | null> {
	const value = parse(await SecureStore.getItemAsync(PAIRING));
	return isPairing(value) ? value : null;
}

async function writePairing(pairing: StoredPairing): Promise<void> {
	await SecureStore.setItemAsync(PAIRING, JSON.stringify(pairing));
	publish({ deviceId: pairing.deviceId });
}

async function clearPairing(): Promise<void> {
	await SecureStore.deleteItemAsync(PAIRING);
	publish({ deviceId: null });
}

export async function readSettings(): Promise<WatchSettings> {
	const value = parse(await SecureStore.getItemAsync(SETTINGS)) as Partial<
		Record<keyof WatchSettings, unknown>
	> | null;
	const modules = Array.isArray(value?.modules)
		? (value.modules.filter(
				(module) => module === "training" || module === "today",
			) as WatchModule[])
		: DEFAULT_WATCH_SETTINGS.modules;
	return {
		modules,
		restTap:
			typeof value?.restTap === "boolean"
				? value.restTap
				: DEFAULT_WATCH_SETTINGS.restTap,
		unpaired: value?.unpaired === true,
	};
}

async function writeSettings(settings: WatchSettings): Promise<void> {
	const json = JSON.stringify(settings);
	await SecureStore.setItemAsync(SETTINGS, json);
	// A new object re-runs the pairing effect; only a real change may.
	if (json !== JSON.stringify(snapshot.settings)) publish({ settings });
}

/** This install's id for `watch.pair`, made once; pairing again replaces its row. */
export async function installId(): Promise<string> {
	const stored = await SecureStore.getItemAsync(INSTALL_ID);
	if (stored && /^[A-Za-z0-9-]{8,64}$/.test(stored)) return stored;
	const id = randomUUID();
	await SecureStore.setItemAsync(INSTALL_ID, id);
	return id;
}

async function load(): Promise<void> {
	const [settings, pairing] = await Promise.all([
		readSettings(),
		readPairing(),
	]);
	publish({ loaded: true, settings, deviceId: pairing?.deviceId ?? null });
}

/** Test seam: forget what this module has in memory. */
export function resetWatchStoreForTests() {
	snapshot = {
		loaded: false,
		settings: DEFAULT_WATCH_SETTINGS,
		deviceId: null,
	};
	handoffs = Promise.resolve();
	signingOutAt = null;
}

/**
 * Set while sign-out runs: Clerk still reports the session until `signOut()`
 * ends, and nothing may pair a new key for it meanwhile. A sign-out that
 * fails stops blocking after a minute.
 */
let signingOutAt: number | null = null;
const SIGN_OUT_MS = 60_000;

function signingOut(now: number): boolean {
	return signingOutAt !== null && now - signingOutAt < SIGN_OUT_MS;
}

// -- The handoff --------------------------------------------------------------

/**
 * Handoffs run one after another, in the order things changed, so a pairing
 * still waiting on Convex cannot land after a later sign-out.
 */
let handoffs: Promise<unknown> = Promise.resolve();

function inTurn<T>(handoff: () => Promise<T>): Promise<T> {
	const turn = handoffs.then(handoff);
	handoffs = turn.catch(() => {});
	return turn;
}

function withTimeout<T>(call: Promise<T>): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const timer = setTimeout(
			() => reject(new Error("watch call timed out")),
			CALL_TIMEOUT_MS,
		);
		call.then(
			(value) => {
				clearTimeout(timer);
				resolve(value);
			},
			(error: unknown) => {
				clearTimeout(timer);
				reject(error);
			},
		);
	});
}

export function watchCanPair(state: WatchState): boolean {
	return state.supported && state.paired && state.watchAppInstalled;
}

export type SyncInput = {
	userId: string | null | undefined;
	sessionId: string | null | undefined;
	locale: Locale;
	watch: WatchState;
	pair: PairWatch;
	/** The deviceIds Convex still knows, once loaded; a missing one was revoked. */
	knownDevices?: readonly string[];
	now?: number;
};

export type SyncResult = "unpaired" | "sent" | "paired" | "skipped";

async function send(
	pairing: StoredPairing,
	settings: WatchSettings,
	locale: Locale,
) {
	await updateWatchContext(
		watchContext({
			deviceKey: pairing.key,
			siteUrl: pairing.siteUrl,
			// No unit preference exists yet; Strength Sessions log in kg.
			units: "kg",
			defaultRestSeconds: DEFAULT_REST_SECONDS,
			locale,
			modules: settings.modules,
			restTap: settings.restTap,
		}),
	);
}

/** Brings the watch in step with who is signed in and Profile › Apple Watch. */
export function syncWatch(input: SyncInput): Promise<SyncResult> {
	return inTurn(async () => {
		const settings = await readSettings();
		const now = input.now ?? Date.now();
		if (!input.userId || !input.sessionId) {
			signingOutAt = null;
			await clearPairing();
			await updateWatchContext(watchUnpairedContext());
			return "unpaired";
		}
		const stored = await readPairing();
		if (settings.unpaired) {
			if (stored) await clearPairing();
			await updateWatchContext(watchUnpairedContext());
			return "unpaired";
		}
		if (signingOut(now)) return "skipped";
		const revoked =
			stored &&
			input.knownDevices !== undefined &&
			!input.knownDevices.includes(stored.deviceId) &&
			now - stored.pairedAt > FRESH_MS;
		if (
			stored &&
			stored.userId === input.userId &&
			stored.sessionId === input.sessionId &&
			!revoked
		) {
			await send(stored, settings, input.locale);
			return "sent";
		}
		if (!watchCanPair(input.watch)) {
			// Someone else's pairing must not outlive their session.
			if (stored) {
				await clearPairing();
				await updateWatchContext(watchUnpairedContext());
			}
			return "skipped";
		}
		const answer = await withTimeout(
			input.pair({ installId: await installId(), sessionId: input.sessionId }),
		);
		const siteUrl =
			answer.siteUrl || convexSiteUrl(process.env.EXPO_PUBLIC_CONVEX_URL) || "";
		if (!isDeviceKey(answer.key) || !siteUrl.startsWith("https://"))
			throw new Error("watch.pair answered without a usable pairing");
		const pairing: StoredPairing = {
			userId: input.userId,
			sessionId: input.sessionId,
			deviceId: answer.deviceId,
			key: answer.key,
			siteUrl,
			pairedAt: now,
		};
		await writePairing(pairing);
		await send(pairing, settings, input.locale);
		return "paired";
	});
}

/**
 * Something changed on the phone: the same pairing goes out again, with a new
 * `sentAt`. WatchConnectivity wakes the watch app for it, which then fetches
 * its data and redraws the complications (APP-1183). Never pairs or unpairs.
 */
export function nudgeWatch(locale: Locale): Promise<boolean> {
	return inTurn(async () => {
		if (signingOut(Date.now())) return false;
		const settings = await readSettings();
		const stored = await readPairing();
		if (!stored || settings.unpaired) return false;
		await send(stored, settings, locale);
		return true;
	});
}

/**
 * Nudges a few seconds after the last write, or at once when the app leaves
 * the foreground, where its timers stop. Returns the stop function.
 */
export function nudgeOnChanges(nudge: () => Promise<unknown>): () => void {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const flush = () => {
		if (timer === undefined) return;
		clearTimeout(timer);
		timer = undefined;
		nudge().catch((error: unknown) => {
			// The watch catches up at its next hourly refresh or when opened.
			console.warn("[watch] nudge failed", String(error));
		});
	};
	const stopChanges = onChange((functionName) => {
		if (NOT_ON_WATCH.has(functionName.split(":")[0])) return;
		clearTimeout(timer);
		timer = setTimeout(flush, NUDGE_MS);
	});
	const appState = AppState.addEventListener("change", (state) => {
		if (state !== "active") flush();
	});
	return () => {
		stopChanges();
		appState.remove();
		clearTimeout(timer);
	};
}

/**
 * Sign-out, before Clerk ends the session: Convex drops the watches this
 * session paired, then the phone forgets its pairing. Offline, Clerk's session
 * webhook catches up on Convex's side; sign-out never waits long on it.
 */
export async function forgetWatchSession(
	forget: (args: { sessionId: string }) => Promise<unknown>,
	sessionId: string | null | undefined,
): Promise<void> {
	signingOutAt = Date.now();
	if (sessionId) {
		try {
			await withTimeout(forget({ sessionId }));
		} catch (error) {
			console.warn("[watch] forgetSession failed", String(error));
		}
	}
	await inTurn(async () => {
		await clearPairing();
		await writeSettings({ ...(await readSettings()), unpaired: false });
		await updateWatchContext(watchUnpairedContext());
	});
}

/** Ontkoppelen: Convex takes the key back and the watch wipes its copy. */
export async function unpairWatch(
	revoke: (args: { deviceId: string }) => Promise<unknown>,
): Promise<void> {
	const stored = await readPairing();
	// Revoked first: a failure leaves the pairing as it was, never a live
	// key nobody holds.
	if (stored) await withTimeout(revoke({ deviceId: stored.deviceId }));
	await writeSettings({ ...(await readSettings()), unpaired: true });
	await inTurn(async () => {
		await clearPairing();
		await updateWatchContext(watchUnpairedContext());
	});
}

/** "Opnieuw koppelen", and the switches: the hook pairs or resends. */
export async function changeWatchSettings(
	change: Partial<WatchSettings>,
): Promise<void> {
	await writeSettings({ ...(await readSettings()), ...change });
}

// -- React --------------------------------------------------------------------

export function useWatchStore(): Snapshot {
	const current = useSyncExternalStore(subscribe, () => snapshot);
	useEffect(() => {
		if (!snapshot.loaded) void load();
	}, []);
	return current;
}

export function useWatchState(): WatchState {
	const [state, setState] = useState(getWatchState);
	useEffect(() => {
		setState(getWatchState());
		return addWatchStateListener(setState);
	}, []);
	return state;
}

/** Keeps the watch's pairing in step with who is signed in on the phone. */
export function useWatchPairing(locale: Locale) {
	const { isLoaded, userId, sessionId } = useAuth();
	const pair = useMutation(api.watch.pair);
	const watch = useWatchState();
	const { loaded, settings } = useWatchStore();
	// `devices` answers [] before Convex has the token; only an authenticated
	// answer may say a pairing was revoked.
	const { isAuthenticated } = useConvexAuth();
	const devices = useQuery(
		api.watch.devices,
		userId && isAuthenticated ? {} : "skip",
	);
	const known = devices?.map((device) => device.deviceId);
	const knownKey = known?.join(",");
	const canPair = watchCanPair(watch);
	// biome-ignore lint/correctness/useExhaustiveDependencies: knownKey stands for known
	useEffect(() => {
		if (!isLoaded || !loaded) return;
		syncWatch({
			userId,
			sessionId,
			locale,
			watch,
			pair: (args) => pair(args),
			knownDevices: known,
		}).catch((error: unknown) => {
			// Tried again when sign-in, the watch, the settings or the
			// devices change; the module keeps the last context it sent.
			console.warn("[watch] handoff failed", String(error));
		});
	}, [
		isLoaded,
		loaded,
		userId,
		sessionId,
		locale,
		canPair,
		settings,
		knownKey,
	]);

	useEffect(() => {
		if (canPair) return nudgeOnChanges(() => nudgeWatch(locale));
	}, [canPair, locale]);
}
