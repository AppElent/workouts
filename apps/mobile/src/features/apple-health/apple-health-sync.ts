/**
 * Reads Health and the account's side of the import, and sends it: the glue
 * between the Health seam (`src/data/apple-health.ts`), Convex and the pure
 * rules in `apple-health-review.ts`. Used by the review and by the automatic
 * import on app open.
 */
import { useConvex } from "convex/react";
import { useMemo } from "react";
import { api } from "../../convex/api";
import { readHealthWeights, readHealthWorkouts } from "../../data/apple-health";
import {
	automaticImportItems,
	buildHealthReview,
	type FoundryActivity,
	type HealthKind,
	type HealthReview,
	healthCandidateKeys,
	type ImportItem,
	type ImportOutcome,
	sendHealthImport,
} from "./apple-health-review";

export const DAY_MS = 24 * 60 * 60 * 1000;
/** A review and "Check now" read the last 90 days. */
export const REVIEW_DAYS = 90;
/** The automatic import reads from the last check minus this. */
export const OVERLAP_DAYS = 7;

const SEEN_CHUNK = 500;

/** The Convex calls the import makes. */
export type HealthImportServer = {
	activities(args: {
		sport: "running" | "cycling";
		from: number;
		to: number;
		cursor: string | null;
	}): Promise<{
		items: FoundryActivity[];
		cursor: string | null;
		isDone: boolean;
	}>;
	seen(keys: string[]): Promise<string[]>;
	importItems(
		items: ImportItem[],
	): Promise<{ saved: number; skipped: number; failed: number }>;
};

export function useHealthImportServer(): HealthImportServer {
	const convex = useConvex();
	return useMemo(
		() => ({
			activities: (args) =>
				convex.query(api.activities.list, { ...args, limit: 100 }),
			seen: (keys) => convex.query(api.healthImports.seen, { keys }),
			importItems: (items) =>
				convex.mutation(api.healthImports.importItems, { items }),
		}),
		[convex],
	);
}

/** The local midnight `days` days before `now`. */
export function reviewStart(now: number, days = REVIEW_DAYS): number {
	const date = new Date(now);
	date.setHours(0, 0, 0, 0);
	date.setDate(date.getDate() - (days - 1));
	return date.getTime();
}

/** Reads Health from `since` and builds the review against the account. */
export async function loadHealthReview({
	server,
	since,
	now,
	kinds,
}: {
	server: HealthImportServer;
	since: number;
	now: number;
	kinds: ReadonlySet<HealthKind>;
}): Promise<HealthReview> {
	const sinceDate = new Date(since);
	const [workouts, weights] = await Promise.all([
		kinds.has("workouts") ? readHealthWorkouts(sinceDate) : [],
		kinds.has("weight") ? readHealthWeights(sinceDate) : [],
	]);
	const keys = healthCandidateKeys({ workouts, weights });
	const seen = new Set<string>();
	for (let start = 0; start < keys.length; start += SEEN_CHUNK)
		for (const key of await server.seen(keys.slice(start, start + SEEN_CHUNK)))
			seen.add(key);
	const activities: FoundryActivity[] = [];
	if (workouts.length > 0) {
		// A day either side, so a workout overlapping the window's edge is compared.
		const from = since - DAY_MS;
		const to = now + DAY_MS;
		for (const sport of ["running", "cycling"] as const) {
			if (!workouts.some((workout) => workout.sport === sport)) continue;
			let cursor: string | null = null;
			for (;;) {
				const page = await server.activities({ sport, from, to, cursor });
				activities.push(...page.items);
				if (page.isDone || page.cursor === null) break;
				cursor = page.cursor;
			}
		}
	}
	return buildHealthReview({ workouts, weights, activities, seen, kinds });
}

/** Sends a review's items in batches of at most 50. */
export function sendImport(
	server: HealthImportServer,
	items: readonly ImportItem[],
): Promise<ImportOutcome> {
	return sendHealthImport(items, (batch) => server.importItems(batch));
}

/**
 * The silent import on app open: reads from the last check minus 7 days and
 * sends what a review would check, never a likely duplicate. Throws when
 * anything failed, so the caller keeps the last check and retries next time.
 */
export async function runAutomaticImport({
	server,
	lastCheckAt,
	now,
	kinds,
}: {
	server: HealthImportServer;
	lastCheckAt: number | undefined;
	now: number;
	kinds: ReadonlySet<HealthKind>;
}): Promise<ImportOutcome> {
	const since =
		lastCheckAt === undefined
			? reviewStart(now)
			: lastCheckAt - OVERLAP_DAYS * DAY_MS;
	const review = await loadHealthReview({ server, since, now, kinds });
	const outcome = await sendImport(server, automaticImportItems(review));
	if (outcome.remaining.length > 0) throw new Error("Health import incomplete");
	return outcome;
}
