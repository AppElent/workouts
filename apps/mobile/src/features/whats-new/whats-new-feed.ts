import { fetchWhatsNewFeed, type WhatsNewFeed } from "@foundry/core";
import Constants from "expo-constants";
import { useEffect, useState } from "react";

/**
 * The last feed this launch read, so the notice sheet opens with what the
 * launch check just fetched. Memory only: the HTTP cache already spares
 * appelent.nl, and an offline launch should show nothing extra.
 */
let lastFeed: WhatsNewFeed | null = null;

export async function loadWhatsNewFeed(): Promise<WhatsNewFeed | null> {
	const feed = await fetchWhatsNewFeed();
	if (feed) lastFeed = feed;
	return feed;
}

export type WhatsNewFeedState =
	| { status: "loading" }
	| { status: "ready"; feed: WhatsNewFeed }
	| { status: "unavailable" };

/** The feed for a screen: the launch's copy at once, refreshed on mount. */
export function useWhatsNewFeed(): WhatsNewFeedState {
	const [state, setState] = useState<WhatsNewFeedState>(() =>
		lastFeed ? { status: "ready", feed: lastFeed } : { status: "loading" },
	);
	useEffect(() => {
		let live = true;
		void loadWhatsNewFeed().then((feed) => {
			if (!live) return;
			if (feed) setState({ status: "ready", feed });
			// A failed refresh keeps a copy already shown.
			else
				setState((current) =>
					current.status === "ready" ? current : { status: "unavailable" },
				);
		});
		return () => {
			live = false;
		};
	}, []);
	return state;
}

/** The version the running bundle ships as, the same one Profile's build line shows. */
export function appVersion(): string | null {
	return Constants.expoConfig?.version ?? null;
}

/** Test seam: forget the launch's copy. */
export function resetWhatsNewFeedForTests() {
	lastFeed = null;
}
