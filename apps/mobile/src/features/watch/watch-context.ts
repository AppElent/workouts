/**
 * The application context the phone hands the Foundry watch app (APP-1178,
 * `designs/watch/watch_final.md` › Watch API): `{ deviceKey, siteUrl, units,
 * defaultRestSeconds, locale }`, or `{ unpaired: true }`. The watch reads it in
 * `targets/watch/Core/Pairing.swift` (`PhoneContext`); the keys here and there
 * must match.
 */
import type { Locale } from "../../i18n";

export type WatchContext = {
	deviceKey: string;
	siteUrl: string;
	units: "kg" | "lb";
	defaultRestSeconds: number;
	locale: Locale;
};

const DEVICE_KEY = /^fw_[0-9a-f]{64}$/;

/** A key in the approved shape: `fw_` and 64 lower-case hex (256 bits). */
export function deviceKeyFrom(bytes: Uint8Array): string {
	if (bytes.length !== 32) throw new Error("a watch key is 32 random bytes");
	return `fw_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

export function isDeviceKey(value: string | null | undefined): value is string {
	return typeof value === "string" && DEVICE_KEY.test(value);
}

/**
 * The HTTP Actions origin of a Convex deployment: `https://x.convex.cloud`
 * serves them on `https://x.convex.site`, where the watch API will live
 * (APP-1179). Null for anything the watch would refuse.
 */
export function convexSiteUrl(convexUrl: string | undefined): string | null {
	if (!convexUrl) return null;
	let url: URL;
	try {
		url = new URL(convexUrl);
	} catch {
		return null;
	}
	if (url.protocol !== "https:" || !url.hostname.endsWith(".convex.cloud"))
		return null;
	return `https://${url.hostname.replace(/\.convex\.cloud$/, ".convex.site")}`;
}

/** The context for a pairing. Throws on a key the watch would refuse anyway. */
export function watchContext(context: WatchContext): WatchContext {
	if (!isDeviceKey(context.deviceKey))
		throw new Error("malformed watch device key");
	return { ...context };
}

/** The context that ends the pairing: the watch wipes its key. */
export function watchUnpairedContext(): { unpaired: true } {
	return { unpaired: true };
}
