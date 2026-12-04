/**
 * The spike's key handoff (APP-1178): once someone is signed in, the phone
 * hands the Foundry watch app a device key and its settings as the
 * WatchConnectivity application context; on sign-out it sends
 * `{ unpaired: true }`, so the watch wipes the key, and forgets the stub key,
 * so the next account on this phone gets a new one.
 *
 * The key is a stub until the watch API (APP-1179) issues real ones through
 * `watch.pair`: 32 random bytes made on this phone, kept in its SecureStore,
 * that no server knows. It is sent only by the Development and Preview
 * builds, so a production watch stays on "Open Foundry on your iPhone" until
 * pairing is real.
 */

import { DEFAULT_REST_SECONDS } from "@foundry/core";
import Constants from "expo-constants";
import { getRandomBytes } from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { useEffect } from "react";
import { updateWatchContext } from "../../../modules/watch-connectivity";
import type { Locale } from "../../i18n";
import {
	convexSiteUrl,
	deviceKeyFrom,
	isDeviceKey,
	watchContext,
	watchUnpairedContext,
} from "./watch-context";

const STUB_KEY = "foundry.watch.stubDeviceKey";

/** The stub key for this install, made once. */
export async function stubDeviceKey(): Promise<string> {
	const stored = await SecureStore.getItemAsync(STUB_KEY);
	if (isDeviceKey(stored)) return stored;
	const key = deviceKeyFrom(getRandomBytes(32));
	await SecureStore.setItemAsync(STUB_KEY, key);
	return key;
}

/** Production builds pair for real only once APP-1179 lands. */
export function handsOffStubKey(
	variant: unknown = Constants.expoConfig?.extra?.appVariant,
): boolean {
	return variant === "development" || variant === "preview";
}

export async function sendWatchPairing(locale: Locale): Promise<void> {
	const siteUrl = convexSiteUrl(process.env.EXPO_PUBLIC_CONVEX_URL);
	if (!siteUrl) return;
	await updateWatchContext(
		watchContext({
			deviceKey: await stubDeviceKey(),
			siteUrl,
			// No unit preference exists yet; the Profile › Apple Watch screen
			// (APP-1180) decides where the watch's unit comes from.
			units: "kg",
			defaultRestSeconds: DEFAULT_REST_SECONDS,
			locale,
		}),
	);
}

/**
 * Forgets the stub key first, so a sign-in right after cannot read it back
 * before it is gone, then tells the watch to wipe its copy.
 */
export async function sendWatchUnpaired(): Promise<void> {
	await SecureStore.deleteItemAsync(STUB_KEY);
	await updateWatchContext(watchUnpairedContext());
}

/**
 * Handoffs run one after another, in the order the sign-in state changed, so
 * a pairing still waiting on SecureStore cannot land after a later sign-out
 * and leave the watch paired.
 */
let handoffs: Promise<void> = Promise.resolve();

function inTurn(handoff: () => Promise<void>): Promise<void> {
	const turn = handoffs.then(handoff);
	handoffs = turn.catch(() => {});
	return turn;
}

/** Keeps the watch's pairing in step with who is signed in on the phone. */
export function useWatchHandoff(
	isLoaded: boolean,
	userId: string | null | undefined,
	locale: Locale,
) {
	useEffect(() => {
		if (!isLoaded || !handsOffStubKey()) return;
		const send = inTurn(() =>
			userId ? sendWatchPairing(locale) : sendWatchUnpaired(),
		);
		send.catch((error: unknown) => {
			// The module keeps the context and retries on its own.
			console.warn("[watch] handoff failed", error);
		});
	}, [isLoaded, userId, locale]);
}
