import {
	fetchWhatsNewFeed,
	type WhatsNewRelease,
	webWhatsNew,
} from "@foundry/core";
import { useEffect, useState } from "react";
import { Button } from "#/components/ui/button";
import { Modal, ModalHeader } from "#/components/ui/Modal";
import { useI18n } from "#/lib/i18n";
import { ReleaseNotes } from "./ReleaseNotes";
import { readSeenChanges, writeSeenChanges } from "./seenChanges";

/**
 * Shows the web changes this browser has not seen yet, once (APP-1954,
 * APP-1968). The web matches the feed's changes, not the app version, so a
 * change shows as soon as it is live on the web. A first visit only notes
 * what is there; an offline or failed fetch shows and notes nothing, and the
 * next load tries again. A storage that refuses to read or write shows
 * nothing.
 */
export function WhatsNewNotice() {
	const { locale, messages } = useI18n();
	const copy = messages.whatsNew;
	const [release, setRelease] = useState<WhatsNewRelease | null>(null);
	const [open, setOpen] = useState(false);

	useEffect(() => {
		if (readSeenChanges() === "unavailable") return;
		let live = true;
		void fetchWhatsNewFeed().then((feed) => {
			if (!live || !feed) return;
			// One tab at a time reads, decides and notes, so two tabs that load
			// together never both show it.
			return oneTabAtATime(() => {
				if (!live) return;
				const seen = readSeenChanges();
				if (seen === "unavailable") return;
				const next = webWhatsNew(feed, seen);
				// Never show what cannot be noted: it would show on every load.
				if (!writeSeenChanges(next.seen) || !next.release) return;
				setRelease(next.release);
				setOpen(true);
			});
		});
		return () => {
			live = false;
		};
	}, []);

	if (!release) return null;
	return (
		<Modal open={open} onOpenChange={setOpen} className="sm:max-w-lg">
			<ModalHeader title={copy.noticeTitle} />
			<div className="px-5 py-4">
				<ReleaseNotes release={release} headingLevel={2} />
			</div>
			<div className="flex items-center justify-between gap-3 border-t border-border px-5 py-4">
				<a
					href={release.page[locale]}
					target="_blank"
					rel="noopener noreferrer"
					className="text-sm text-accent-ink hover:underline"
				>
					{copy.allUpdates}
				</a>
				<Button onClick={() => setOpen(false)}>{copy.close}</Button>
			</div>
		</Modal>
	);
}

const LOCK = "foundry:whats-new";

/** Runs `step` under a lock shared by this site's tabs, or at once without Web Locks. */
async function oneTabAtATime(step: () => void): Promise<void> {
	const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
	if (!locks) return step();
	let ran = false;
	try {
		await locks.request(LOCK, () => {
			ran = true;
			step();
		});
	} catch {
		// Only when the lock itself failed; never run a step twice.
		if (!ran) step();
	}
}
