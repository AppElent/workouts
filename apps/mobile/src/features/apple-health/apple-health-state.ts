/**
 * The Apple Health import's state on this phone, per account (ADR 0019,
 * account-data contract): which kinds are on, the last successful check and
 * how many records this phone imported. A new phone or another account starts
 * off, with the review; what the account has already seen lives in the
 * server's `healthImports` ledger, so a fresh start never offers those again.
 *
 * Registered as an account keyspace, so a test-data reset (which also clears
 * the ledger) turns the import off here too.
 */
import { useCallback, useSyncExternalStore } from "react";
import {
	accountKeyspace,
	readLocalJson,
	registerAccountStore,
	writeLocalJson,
} from "../../local-store/local-store";
import type { HealthKind } from "./apple-health-review";

const keys = accountKeyspace("apple-health:v1");

export type AppleHealthState = {
	workouts: boolean;
	weight: boolean;
	/** Epoch ms of the last check whose import fully reached the server. */
	lastCheckAt?: number;
	importedWorkouts: number;
	importedWeights: number;
};

export const APPLE_HEALTH_OFF: AppleHealthState = {
	workouts: false,
	weight: false,
	importedWorkouts: 0,
	importedWeights: 0,
};

function parse(value: unknown): AppleHealthState {
	if (!value || typeof value !== "object") throw new Error("shape");
	const v = value as Record<string, unknown>;
	const count = (x: unknown) =>
		typeof x === "number" && Number.isSafeInteger(x) && x >= 0 ? x : 0;
	return {
		workouts: v.workouts === true,
		weight: v.weight === true,
		...(typeof v.lastCheckAt === "number" && Number.isFinite(v.lastCheckAt)
			? { lastCheckAt: v.lastCheckAt }
			: {}),
		importedWorkouts: count(v.importedWorkouts),
		importedWeights: count(v.importedWeights),
	};
}

export function isAppleHealthOn(state: AppleHealthState) {
	return state.workouts || state.weight;
}

export function enabledKinds(state: AppleHealthState): Set<HealthKind> {
	const kinds = new Set<HealthKind>();
	if (state.workouts) kinds.add("workouts");
	if (state.weight) kinds.add("weight");
	return kinds;
}

const listeners = new Set<() => void>();
const cache = new Map<string, AppleHealthState>();

export function readAppleHealthState(subject: string): AppleHealthState {
	const cached = cache.get(subject);
	if (cached) return cached;
	const read = readLocalJson(keys.key(subject), parse);
	const state = read.ok && read.value ? read.value : APPLE_HEALTH_OFF;
	cache.set(subject, state);
	return state;
}

export function updateAppleHealthState(
	subject: string,
	change: (state: AppleHealthState) => AppleHealthState,
) {
	const next = change(readAppleHealthState(subject));
	cache.set(subject, next);
	writeLocalJson(keys.key(subject), next);
	for (const listener of listeners) listener();
}

// A reset clears the stored copy through the keyspace; drop the memory one too.
registerAccountStore({
	name: "apple-health-memory",
	clear(subject) {
		cache.delete(subject);
		for (const listener of listeners) listener();
	},
});

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

/** The state for `subject`; off while signed out. */
export function useAppleHealthState(subject: string | undefined) {
	const state = useSyncExternalStore(subscribe, () =>
		subject ? readAppleHealthState(subject) : APPLE_HEALTH_OFF,
	);
	const update = useCallback(
		(change: (state: AppleHealthState) => AppleHealthState) => {
			if (subject) updateAppleHealthState(subject, change);
		},
		[subject],
	);
	return [state, update] as const;
}
