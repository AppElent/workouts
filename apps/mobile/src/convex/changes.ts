/**
 * Says when this phone has written something to Convex, for whoever shows the
 * same data elsewhere (the Apple Watch, `features/watch/watch-pairing.ts`).
 * The shared client calls `noteChange` after each write that succeeded; only
 * the function's name is passed on, never its arguments.
 */

type Listener = (functionName: string) => void;

const listeners = new Set<Listener>();

export function noteChange(functionName: string): void {
	for (const listener of listeners) listener(functionName);
}

/** Returns the unsubscribe function. */
export function onChange(listener: Listener): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}
