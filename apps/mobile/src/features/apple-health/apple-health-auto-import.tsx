import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { useOnline } from "../../convex/online";
import { useAccountWrite } from "../../data/account-write";
import { appleHealthAvailable } from "../../data/apple-health";
import {
	enabledKinds,
	isAppleHealthOn,
	readAppleHealthState,
	updateAppleHealthState,
} from "./apple-health-state";
import { runAutomaticImport, useHealthImportServer } from "./apple-health-sync";

/** At most one automatic check per this long, however often the app opens. */
const THROTTLE_MS = 15 * 60 * 1000;

/**
 * The silent import once the review has been done (ADR 0019): on app open and
 * on every return to the foreground, reads Health from the last check minus 7
 * days and imports what is new and not a likely duplicate. A failure says
 * nothing and keeps the last check, so the next open tries again.
 */
export function AppleHealthAutoImport() {
	const { subject } = useAccountWrite();
	const online = useOnline();
	const server = useHealthImportServer();
	const running = useRef(false);
	const lastRun = useRef(0);

	useEffect(() => {
		if (!subject || !online || !appleHealthAvailable()) return;
		const account = subject;
		async function check() {
			const state = readAppleHealthState(account);
			if (!isAppleHealthOn(state) || running.current) return;
			const now = Date.now();
			if (now - lastRun.current < THROTTLE_MS) return;
			running.current = true;
			lastRun.current = now;
			try {
				const outcome = await runAutomaticImport({
					server,
					lastCheckAt: state.lastCheckAt,
					now,
					kinds: enabledKinds(state),
				});
				updateAppleHealthState(account, (current) => ({
					...current,
					lastCheckAt: now,
					importedWorkouts: current.importedWorkouts + outcome.savedWorkouts,
					importedWeights: current.importedWeights + outcome.savedWeights,
				}));
			} catch {
				// Silent by design; the next open tries again.
			} finally {
				running.current = false;
			}
		}
		void check();
		const subscription = AppState.addEventListener("change", (next) => {
			if (next === "active") void check();
		});
		return () => subscription.remove();
	}, [subject, online, server]);

	return null;
}
