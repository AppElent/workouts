/**
 * The JavaScript face of the local WatchConnectivity module (APP-1178). iOS
 * only; elsewhere, on a device without WatchConnectivity (an iPad), and in a
 * build without the module, every call reports `unsupported` and sends nothing. Build the context with
 * `src/features/watch/watch-context.ts`.
 */
import { type NativeModule, requireOptionalNativeModule } from "expo";

export type WatchState =
	| { supported: false }
	| {
			supported: true;
			activated: boolean;
			paired: boolean;
			watchAppInstalled: boolean;
			/** A context waits for the session, a paired watch or the watch app. */
			pending: boolean;
			lastError?: string;
	  };

type Events = { onStateChange: (state: WatchState) => void };

declare class FoundryWatchConnectivity extends NativeModule<Events> {
	updateContext(
		context: Record<string, unknown>,
	): Promise<"sent" | "queued" | "unsupported">;
	getState(): WatchState;
}

const native = requireOptionalNativeModule<FoundryWatchConnectivity>(
	"FoundryWatchConnectivity",
);

/** Hands the watch its context. `'queued'` goes out by itself later. */
export async function updateWatchContext(
	context: Record<string, unknown>,
): Promise<"sent" | "queued" | "unsupported"> {
	if (!native) return "unsupported";
	return await native.updateContext(context);
}

export function getWatchState(): WatchState {
	return native?.getState() ?? { supported: false };
}

/** Calls back when the watch pairs, installs Foundry, or goes; returns the unsubscribe. */
export function addWatchStateListener(
	listener: (state: WatchState) => void,
): () => void {
	if (!native) return () => {};
	const subscription = native.addListener("onStateChange", listener);
	return () => subscription.remove();
}
