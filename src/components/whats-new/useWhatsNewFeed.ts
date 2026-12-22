import { fetchWhatsNewFeed, type WhatsNewFeed } from "@foundry/core";
import { useEffect, useState } from "react";

export type WhatsNewFeedState =
	| { status: "loading" }
	| { status: "ready"; feed: WhatsNewFeed }
	| { status: "unavailable" };

/** The appelent.nl feed, fetched once per mount; offline reads as unavailable. */
export function useWhatsNewFeed(): WhatsNewFeedState {
	const [state, setState] = useState<WhatsNewFeedState>({ status: "loading" });
	useEffect(() => {
		let live = true;
		void fetchWhatsNewFeed().then((feed) => {
			if (live)
				setState(feed ? { status: "ready", feed } : { status: "unavailable" });
		});
		return () => {
			live = false;
		};
	}, []);
	return state;
}
