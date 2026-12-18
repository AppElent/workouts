/**
 * What an Apple Health check offers for import (ADR 0019): pure, so the
 * rules are tested without Health or Convex.
 *
 * - Workouts Foundry's own Watch app wrote are left out: they are already
 *   Foundry activities.
 * - Workouts without a distance cannot be imported; only their count shows.
 * - Weight is the earliest sample of each local day, in the sample's own time
 *   zone when Health stores one, otherwise the phone's.
 * - A likely duplicate starts unchecked with its reason: it overlaps a Foundry
 *   activity of the same sport, or another Health workout of the same sport
 *   (the Apple Watch one stays checked).
 * - Keys the account has already seen (imported or unchecked before) are left
 *   out entirely.
 */
import {
	type EnduranceSport,
	type IsoDate,
	isoDateAt,
	isRealIsoDate,
} from "@foundry/core";
import type { HealthWeight, HealthWorkout } from "../../data/apple-health";

/** Workouts written by Foundry's own Watch app (every build variant). */
const OWN_BUNDLE_PREFIX = "com.appelent.foundry";

export type HealthKind = "workouts" | "weight";

export type DuplicateReason =
	/** Overlaps an activity logged in Foundry by hand. */
	| { kind: "own" }
	/** Overlaps an Apple Watch workout in Health. */
	| { kind: "watch"; source: string }
	/** Overlaps another Health workout, or one imported before. */
	| { kind: "health"; source: string };

export type ReviewWorkout = {
	key: string;
	sport: EnduranceSport;
	start: number;
	end: number;
	durationSeconds: number;
	distanceMeters: number;
	sourceName: string;
	environment?: "indoor" | "outdoor";
	elevationGainMeters?: number;
	averageHeartRate?: number;
	maxHeartRate?: number;
	/** Present on a likely duplicate, which starts unchecked. */
	duplicate?: DuplicateReason;
};

export type ReviewWeightDay = {
	key: string;
	day: IsoDate;
	/** The sample's instant, epoch ms. */
	date: number;
	weightKg: number;
};

export type HealthReview = {
	running: ReviewWorkout[];
	cycling: ReviewWorkout[];
	/** Oldest day first. */
	weights: ReviewWeightDay[];
	/** Running and cycling workouts without a distance. */
	withoutDistance: number;
	/** Items Health returned that the account has already seen. */
	alreadySeen: number;
};

/** A Foundry activity in the checked window (`api.activities.list`). */
export type FoundryActivity = {
	sport: string;
	occurredAt: number;
	durationSeconds: number;
	source?: "appleHealth";
};

export type ImportItem =
	| {
			kind: "workout";
			key: string;
			sport: EnduranceSport;
			occurredAt: number;
			durationSeconds: number;
			distanceMeters: number;
			environment?: "indoor" | "outdoor";
			elevationGainMeters?: number;
			averageHeartRate?: number;
			maxHeartRate?: number;
	  }
	| { kind: "weight"; key: string; date: number; weightKg: number }
	| { kind: "skip"; key: string };

export const workoutKey = (uuid: string) => `workout:${uuid}`;
export const weightKey = (day: IsoDate) => `weight:${day}`;

function isOwnWatch(workout: HealthWorkout) {
	return workout.sourceBundleId.startsWith(OWN_BUNDLE_PREFIX);
}

function isAppleWatch(workout: HealthWorkout) {
	return (
		workout.productType?.startsWith("Watch") === true ||
		workout.sourceName.includes("Watch")
	);
}

function overlaps(
	a: { start: number; end: number },
	b: { start: number; end: number },
) {
	return a.start < b.end && b.start < a.end;
}

/** The local calendar day of `at` in `timeZone`, or the phone's day. */
export function localDay(at: number, timeZone?: string): IsoDate {
	if (timeZone) {
		try {
			const parts = new Intl.DateTimeFormat("en-CA", {
				timeZone,
				year: "numeric",
				month: "2-digit",
				day: "2-digit",
			}).formatToParts(new Date(at));
			const part = (type: string) =>
				parts.find((item) => item.type === type)?.value;
			const day = `${part("year")}-${part("month")}-${part("day")}`;
			if (isRealIsoDate(day)) return day;
		} catch {
			// An unknown zone falls back to the phone's day.
		}
	}
	return isoDateAt(at, -new Date(at).getTimezoneOffset());
}

const round = (value: number, digits: number) => {
	const factor = 10 ** digits;
	return Math.round(value * factor) / factor;
};

export function buildHealthReview({
	workouts,
	weights,
	activities,
	seen,
	kinds,
}: {
	workouts: readonly HealthWorkout[];
	weights: readonly HealthWeight[];
	activities: readonly FoundryActivity[];
	seen: ReadonlySet<string>;
	kinds: ReadonlySet<HealthKind>;
}): HealthReview {
	const review: HealthReview = {
		running: [],
		cycling: [],
		weights: [],
		withoutDistance: 0,
		alreadySeen: 0,
	};
	if (kinds.has("workouts")) {
		const candidates: (HealthWorkout & { distanceMeters: number })[] = [];
		for (const workout of workouts) {
			if (isOwnWatch(workout)) continue;
			if (seen.has(workoutKey(workout.uuid))) {
				review.alreadySeen++;
				continue;
			}
			if (workout.distanceMeters === undefined) {
				review.withoutDistance++;
				continue;
			}
			candidates.push({ ...workout, distanceMeters: workout.distanceMeters });
		}
		candidates.sort(
			(a, b) => a.start - b.start || a.uuid.localeCompare(b.uuid),
		);
		for (const workout of candidates) {
			const foundry = activities.find(
				(activity) =>
					activity.sport === workout.sport &&
					overlaps(workout, {
						start: activity.occurredAt,
						end: activity.occurredAt + activity.durationSeconds * 1000,
					}),
			);
			const twins = candidates.filter(
				(other) =>
					other !== workout &&
					other.sport === workout.sport &&
					overlaps(workout, other),
			);
			let duplicate: DuplicateReason | undefined;
			if (foundry)
				duplicate =
					foundry.source === "appleHealth"
						? { kind: "health", source: workout.sourceName }
						: { kind: "own" };
			else if (!isAppleWatch(workout) && twins.some(isAppleWatch))
				duplicate = { kind: "watch", source: workout.sourceName };
			else if (
				// Without a Watch among them, the earliest of the twins stays.
				!isAppleWatch(workout) &&
				twins.some(
					(other) =>
						!isAppleWatch(other) &&
						candidates.indexOf(other) < candidates.indexOf(workout),
				)
			)
				duplicate = { kind: "health", source: workout.sourceName };
			const row: ReviewWorkout = {
				key: workoutKey(workout.uuid),
				sport: workout.sport,
				start: workout.start,
				end: workout.end,
				durationSeconds: Math.round(workout.durationSeconds),
				distanceMeters: round(workout.distanceMeters, 1),
				sourceName: workout.sourceName,
				...(workout.indoor === undefined
					? {}
					: { environment: workout.indoor ? "indoor" : "outdoor" }),
				...(workout.elevationGainMeters === undefined
					? {}
					: { elevationGainMeters: Math.round(workout.elevationGainMeters) }),
				...(workout.averageHeartRate === undefined
					? {}
					: { averageHeartRate: Math.round(workout.averageHeartRate) }),
				...(workout.maxHeartRate === undefined
					? {}
					: { maxHeartRate: Math.round(workout.maxHeartRate) }),
				...(duplicate ? { duplicate } : {}),
			};
			review[workout.sport].push(row);
		}
		// Newest first, as in the activity history.
		review.running.reverse();
		review.cycling.reverse();
	}
	if (kinds.has("weight")) {
		const byDay = new Map<IsoDate, ReviewWeightDay>();
		const seenDays = new Set<IsoDate>();
		for (const sample of [...weights].sort((a, b) => a.at - b.at)) {
			if (!Number.isFinite(sample.kg) || sample.kg <= 0) continue;
			const day = localDay(sample.at, sample.timeZone);
			if (seen.has(weightKey(day))) {
				seenDays.add(day);
				continue;
			}
			if (byDay.has(day)) continue;
			byDay.set(day, {
				key: weightKey(day),
				day,
				date: Math.round(sample.at),
				weightKg: round(sample.kg, 1),
			});
		}
		review.weights = [...byDay.values()].sort((a, b) =>
			a.day.localeCompare(b.day),
		);
		review.alreadySeen += seenDays.size;
	}
	return review;
}

/** Every key the review offers, to ask the server which it has seen. */
export function healthCandidateKeys({
	workouts,
	weights,
}: {
	workouts: readonly HealthWorkout[];
	weights: readonly HealthWeight[];
}): string[] {
	const keys = new Set<string>();
	for (const workout of workouts)
		if (!isOwnWatch(workout) && workout.distanceMeters !== undefined)
			keys.add(workoutKey(workout.uuid));
	for (const weight of weights)
		keys.add(weightKey(localDay(weight.at, weight.timeZone)));
	return [...keys];
}

/** The review's starting choice: everything except likely duplicates. */
export function defaultSelection(review: HealthReview): Set<string> {
	const selected = new Set<string>();
	for (const row of [...review.running, ...review.cycling])
		if (!row.duplicate) selected.add(row.key);
	for (const day of review.weights) selected.add(day.key);
	return selected;
}

/**
 * What a confirmed review sends: checked rows as records, unchecked ones as
 * `skip`, so they are remembered and not offered again.
 */
export function reviewImportItems(
	review: HealthReview,
	selected: ReadonlySet<string>,
): ImportItem[] {
	const items: ImportItem[] = [];
	for (const row of [...review.running, ...review.cycling]) {
		if (!selected.has(row.key)) {
			items.push({ kind: "skip", key: row.key });
			continue;
		}
		items.push({
			kind: "workout",
			key: row.key,
			sport: row.sport,
			occurredAt: Math.round(row.start),
			durationSeconds: row.durationSeconds,
			distanceMeters: row.distanceMeters,
			...(row.environment ? { environment: row.environment } : {}),
			...(row.elevationGainMeters === undefined
				? {}
				: { elevationGainMeters: row.elevationGainMeters }),
			...(row.averageHeartRate === undefined
				? {}
				: { averageHeartRate: row.averageHeartRate }),
			...(row.maxHeartRate === undefined
				? {}
				: { maxHeartRate: row.maxHeartRate }),
		});
	}
	for (const day of review.weights)
		items.push(
			selected.has(day.key)
				? {
						kind: "weight",
						key: day.key,
						date: day.date,
						weightKg: day.weightKg,
					}
				: { kind: "skip", key: day.key },
		);
	return items;
}

/**
 * What the automatic import on app open sends: only the rows a review would
 * check, never a likely duplicate, and no skips (a later "Check now" still
 * offers the duplicates).
 */
export function automaticImportItems(review: HealthReview): ImportItem[] {
	return reviewImportItems(review, defaultSelection(review)).filter(
		(item) => item.kind !== "skip",
	);
}

export const IMPORT_BATCH = 50;

export type ImportOutcome = {
	/** Items the server holds now (saved, or already known). */
	saved: number;
	/** Records the server saved, by kind, for the screen's counts. */
	savedWorkouts: number;
	savedWeights: number;
	total: number;
	/** Items in batches that did not reach the server; retry sends these. */
	remaining: ImportItem[];
};

/**
 * Sends items in batches of at most 50, in order. A batch that fails stops the
 * run; it and the batches after it are returned as `remaining`. The server
 * skips keys it already knows, so sending a batch twice is safe.
 */
export async function sendHealthImport(
	items: readonly ImportItem[],
	send: (batch: ImportItem[]) => Promise<{
		saved: number;
		skipped: number;
		failed: number;
	}>,
): Promise<ImportOutcome> {
	const records = items.filter((item) => item.kind !== "skip").length;
	const outcome: ImportOutcome = {
		saved: 0,
		savedWorkouts: 0,
		savedWeights: 0,
		total: records,
		remaining: [],
	};
	for (let start = 0; start < items.length; start += IMPORT_BATCH) {
		const batch = items.slice(start, start + IMPORT_BATCH);
		try {
			const result = await send(batch);
			const batchRecords = batch.filter((item) => item.kind !== "skip");
			outcome.saved += Math.max(0, batchRecords.length - result.failed);
			// Counts are approximate when the server skipped a known key.
			const workouts = batchRecords.filter(
				(item) => item.kind === "workout",
			).length;
			const savedHere = Math.min(result.saved, batchRecords.length);
			outcome.savedWorkouts += Math.min(workouts, savedHere);
			outcome.savedWeights += Math.max(0, savedHere - workouts);
		} catch {
			outcome.remaining = items.slice(start);
			break;
		}
	}
	return outcome;
}
