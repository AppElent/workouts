/**
 * "Put this text in the Log food search when you are back."
 *
 * The typed-lines review (APP-626) sits over Log food. After logging it
 * leaves only the unmatched parts in the field, and "Kies zelf" puts one part
 * last so the results are for it. Log food is mounted underneath, so it
 * follows the request at once; a request is applied once.
 */
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";

type Request = { readonly text: string };

let pending: Request | undefined;
const listeners = new Set<() => void>();

export function requestLogFoodQuery(text: string) {
	pending = { text };
	for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

export function useLogFoodQueryRequest(onRequest: (text: string) => void) {
	const request = useSyncExternalStore(subscribe, () => pending);
	const handler = useRef(onRequest);
	handler.current = onRequest;
	useLayoutEffect(() => {
		if (!request) return;
		if (pending === request) pending = undefined;
		handler.current(request.text);
	}, [request]);
}
