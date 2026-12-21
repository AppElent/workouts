import { releaseForVersion, whatsNewLaunchStep } from "@foundry/core";
import { useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import { appVersion, loadWhatsNewFeed } from "./whats-new-feed";
import { readSeenVersion, writeSeenVersion } from "./whats-new-seen";

/**
 * Opens this version's release notes once after an update (APP-1954). The
 * first launch with this feature, or a fresh install, only notes the version.
 * Offline, a failed fetch, or a version the feed has no release for yet
 * shows nothing and notes nothing, so a later launch tries again.
 */
export function useWhatsNewPrompt() {
	const router = useRouter();
	const checked = useRef(false);

	useEffect(() => {
		const version = appVersion();
		if (checked.current || !version) return;
		checked.current = true;
		const step = whatsNewLaunchStep(readSeenVersion(version), version);
		if (step === "remember") writeSeenVersion(version);
		if (step !== "check") return;
		void loadWhatsNewFeed().then((feed) => {
			if (!feed || !releaseForVersion(feed, version)) return;
			writeSeenVersion(version);
			router.push({ pathname: "/whats-new-release", params: { version } });
		});
	}, [router]);
}
