/**
 * The What's new changes this browser has seen (or skipped), as the keys
 * `webWhatsNew` returns (APP-1968). Per browser, not per account, like the
 * phone's device key. `null` when none were noted yet; `"unavailable"` when
 * storage refuses (private mode, quota), so the notice is missed rather than
 * shown on every load.
 */
const STORAGE_KEY = "foundry:whats-new-seen-changes";
// APP-1954 kept the last version shown; the web no longer matches versions.
const OLD_STORAGE_KEY = "foundry:whats-new-seen";

export function readSeenChanges(): string[] | null | "unavailable" {
	try {
		const stored = window.localStorage.getItem(STORAGE_KEY);
		if (stored === null) return null;
		const parsed: unknown = JSON.parse(stored);
		return Array.isArray(parsed)
			? parsed.filter((key): key is string => typeof key === "string")
			: null;
	} catch {
		// A refusing storage throws on read; a damaged value starts over.
		return storageWorks() ? null : "unavailable";
	}
}

/** `false` when storage refused, so the caller shows nothing it cannot note. */
export function writeSeenChanges(keys: readonly string[]): boolean {
	try {
		window.localStorage.setItem(STORAGE_KEY, JSON.stringify(keys));
	} catch {
		return false;
	}
	try {
		window.localStorage.removeItem(OLD_STORAGE_KEY);
	} catch {
		// The old key only lingers.
	}
	return true;
}

function storageWorks(): boolean {
	try {
		window.localStorage.getItem(STORAGE_KEY);
		return true;
	} catch {
		return false;
	}
}
