/**
 * The app version this phone last showed (or skipped) What's new for. Per
 * device, not per account: an update is a fact of the phone. An unreadable
 * store reads as already seen, so the notice is missed once rather than shown
 * on every launch.
 */
import {
	DEVICE_KEYS,
	readLocalJson,
	writeLocalJson,
} from "../../local-store/local-store";

const asVersion = (value: unknown) => {
	if (typeof value !== "string") throw new TypeError("version");
	return value;
};

export function readSeenVersion(current: string): string | null {
	const read = readLocalJson(DEVICE_KEYS.whatsNewSeen, asVersion);
	return read.ok ? read.value : current;
}

export function writeSeenVersion(version: string) {
	writeLocalJson(DEVICE_KEYS.whatsNewSeen, version);
}
