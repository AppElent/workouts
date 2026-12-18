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
import {
	type HealthImportServer,
	runAutomaticImport,
	useHealthImportServer,
} from "./apple-health-sync";
import { useAppleHealthSession } from "./use-apple-health-session";

class ImportCancelled extends Error {}

/**
 * The server calls of one run, refused once the run is cancelled: the Convex
 * client outlives an account switch, so a late batch would otherwise land in
 * the next account (account-data contract, account isolation).
 */
function cancellable(
	server: HealthImportServer,
	cancelled: () => boolean,
): HealthImportServer {
	const guard = <T,>(call: () => Promise<T>) => {
		if (cancelled()) return Promise.reject(new ImportCancelled());
		return call().then((value) => {
			if (cancelled()) throw new ImportCancelled();
			return value;
		});
	};
	return {
		activities: (args) => guard(() => server.activities(args)),
		seen: (keys) => guard(() => server.seen(keys)),
		importItems: (items) => guard(() => server.importItems(items)),
	};
}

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
	const [, session] = useAppleHealthSession();
	const running = useRef(false);
	const lastRun = useRef(0);

	useEffect(() => {
		if (!subject || !online || !appleHealthAvailable()) return;
		const account = subject;
		let cancelled = false;
		const guarded = cancellable(server, () => cancelled);
		async function check() {
			const state = readAppleHealthState(account);
			if (!isAppleHealthOn(state) || running.current) return;
			// An open review decides what is saved; an automatic save now could
			// land an item before the review's skip of it does.
			if (session.busy()) return;
			const now = Date.now();
			if (now - lastRun.current < THROTTLE_MS) return;
			running.current = true;
			lastRun.current = now;
			try {
				const outcome = await runAutomaticImport({
					server: guarded,
					lastCheckAt: state.lastCheckAt,
					now,
					kinds: enabledKinds(state),
				});
				if (cancelled) return;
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
		return () => {
			cancelled = true;
			subscription.remove();
		};
	}, [subject, online, server, session]);

	return null;
}
