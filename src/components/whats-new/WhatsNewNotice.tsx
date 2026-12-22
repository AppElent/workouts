import {
	fetchWhatsNewFeed,
	fmt,
	releaseForVersion,
	type WhatsNewRelease,
	whatsNewLaunchStep,
} from "@foundry/core";
import { useEffect, useState } from "react";
import { Button } from "#/components/ui/button";
import { Modal, ModalHeader } from "#/components/ui/Modal";
import { useI18n } from "#/lib/i18n";
import { ReleaseNotes } from "./ReleaseNotes";
import { readSeenVersion, writeSeenVersion } from "./seenVersion";

/**
 * Shows this version's release notes once after an update (APP-1954). A first
 * visit only notes the version; an offline or failed fetch, or a version the
 * feed has no release for yet, shows nothing and tries again next load.
 */
export function WhatsNewNotice({
	version = import.meta.env.VITE_APP_VERSION,
}: {
	version?: string;
}) {
	const { locale, messages } = useI18n();
	const copy = messages.whatsNew;
	const [release, setRelease] = useState<WhatsNewRelease | null>(null);
	const [open, setOpen] = useState(false);

	useEffect(() => {
		if (!version) return;
		const step = whatsNewLaunchStep(readSeenVersion(version), version);
		if (step === "remember") writeSeenVersion(version);
		if (step !== "check") return;
		let live = true;
		void fetchWhatsNewFeed().then((feed) => {
			const found = feed && releaseForVersion(feed, version);
			if (!live || !found) return;
			writeSeenVersion(version);
			setRelease(found);
			setOpen(true);
		});
		return () => {
			live = false;
		};
	}, [version]);

	if (!release) return null;
	return (
		<Modal open={open} onOpenChange={setOpen} className="sm:max-w-lg">
			<ModalHeader title={fmt(copy.noticeTitle, { version })} />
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
