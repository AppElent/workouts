/**
 * The app version this browser last showed (or skipped) What's new for. Per
 * browser, not per account, like the phone's device key. A storage that
 * refuses (private mode, quota) reads as already seen, so the notice is
 * missed rather than shown on every load.
 */
const STORAGE_KEY = "foundry:whats-new-seen";

export function readSeenVersion(fallback: string): string | null {
	try {
		return window.localStorage.getItem(STORAGE_KEY);
	} catch {
		return fallback;
	}
}

export function writeSeenVersion(version: string) {
	try {
		window.localStorage.setItem(STORAGE_KEY, version);
	} catch {
		// Nothing to do: the notice may show once more.
	}
}
