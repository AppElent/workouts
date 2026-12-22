import { releaseForVersion, whatsNewLaunchStep } from "@foundry/core";
import { usePathname, useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import { appVersion, loadWhatsNewFeed } from "./whats-new-feed";
import { readSeenVersion, writeSeenVersion } from "./whats-new-seen";

/** The tab roots: the only places the notes may open over. */
const TAB_ROOTS = new Set([
	"/",
	"/train",
	"/nutrition",
	"/progress",
	"/profile",
]);

/** One check per app launch, even when the tab shell mounts again. */
let checkedThisLaunch = false;

export function resetWhatsNewPromptForTests() {
	checkedThisLaunch = false;
}

/**
 * Opens this version's release notes once after an update (APP-1954). The
 * first launch with this feature, or a fresh install, only notes the version.
 * Offline, a failed fetch, or a version the feed has no release for yet
 * shows nothing and notes nothing, so a later launch tries again. When the
 * feed arrives while the person is past a tab root (a session, an editor,
 * the First Run) or the tab shell is gone, it waits for a later launch too.
 */
export function useWhatsNewPrompt() {
	const router = useRouter();
	const pathname = usePathname();
	const pathnameRef = useRef(pathname);
	pathnameRef.current = pathname;

	useEffect(() => {
		const version = appVersion();
		if (checkedThisLaunch || !version) return;
		checkedThisLaunch = true;
		const step = whatsNewLaunchStep(readSeenVersion(version), version);
		if (step === "remember") writeSeenVersion(version);
		if (step !== "check") return;
		let live = true;
		let settled = false;
		void loadWhatsNewFeed().then((feed) => {
			settled = true;
			if (!live || !TAB_ROOTS.has(pathnameRef.current)) return;
			if (!feed || !releaseForVersion(feed, version)) return;
			writeSeenVersion(version);
			router.push({ pathname: "/whats-new-release", params: { version } });
		});
		return () => {
			live = false;
			// Unmounted mid-fetch: let the next mount check again.
			if (!settled) checkedThisLaunch = false;
		};
	}, [router]);
}
