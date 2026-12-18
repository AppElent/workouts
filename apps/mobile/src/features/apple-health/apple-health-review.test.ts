import type { HealthWeight, HealthWorkout } from "../../data/apple-health";
import {
	automaticImportItems,
	buildHealthReview,
	defaultSelection,
	type HealthKind,
	type ImportItem,
	localDay,
	reviewImportItems,
	sendHealthImport,
	weightKey,
	workoutKey,
} from "./apple-health-review";

const BOTH: ReadonlySet<HealthKind> = new Set(["workouts", "weight"]);
const T0 = Date.UTC(2026, 11, 15, 7, 0);
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const AMS = "Europe/Amsterdam";

function workout(
	over: Partial<HealthWorkout> & { uuid: string },
): HealthWorkout {
	return {
		sport: "running",
		start: T0,
		end: T0 + 45 * MIN,
		durationSeconds: 45 * 60,
		distanceMeters: 8200,
		sourceName: "Apple Watch",
		sourceBundleId: "com.apple.health.ABC",
		productType: "Watch7,1",
		...over,
	};
}

function review(input: Partial<Parameters<typeof buildHealthReview>[0]> = {}) {
	return buildHealthReview({
		workouts: [],
		weights: [],
		activities: [],
		seen: new Set(),
		kinds: BOTH,
		...input,
	});
}

describe("buildHealthReview", () => {
	it("skips workouts recorded by Foundry's own Watch app", () => {
		const result = review({
			workouts: [
				workout({
					uuid: "own",
					sourceBundleId: "com.appelent.foundry.watchkitapp",
				}),
				workout({
					uuid: "own-dev",
					start: T0 + DAY,
					end: T0 + DAY + MIN,
					sourceBundleId: "com.appelent.foundry.dev.watch",
				}),
				workout({
					uuid: "other",
					start: T0 + 2 * DAY,
					end: T0 + 2 * DAY + MIN,
				}),
			],
		});
		expect(result.running.map((row) => row.key)).toEqual([workoutKey("other")]);
	});

	it("counts workouts without a distance instead of offering them", () => {
		const result = review({
			workouts: [
				workout({ uuid: "a", distanceMeters: undefined }),
				workout({
					uuid: "b",
					sport: "cycling",
					distanceMeters: undefined,
					start: T0 + DAY,
					end: T0 + DAY + MIN,
				}),
				workout({ uuid: "c", start: T0 + 2 * DAY, end: T0 + 2 * DAY + MIN }),
			],
		});
		expect(result.withoutDistance).toBe(2);
		expect(result.running).toHaveLength(1);
		expect(result.cycling).toHaveLength(0);
	});

	it("leaves out keys the account has already seen", () => {
		const day = localDay(T0);
		const result = review({
			workouts: [workout({ uuid: "seen" })],
			weights: [{ uuid: "w", at: T0, kg: 80 }],
			seen: new Set([workoutKey("seen"), weightKey(day)]),
		});
		expect(result.running).toEqual([]);
		expect(result.weights).toEqual([]);
		expect(result.alreadySeen).toBe(2);
	});

	it("unchecks a workout that overlaps a run logged in Foundry", () => {
		const result = review({
			workouts: [workout({ uuid: "a" })],
			activities: [
				{ sport: "running", occurredAt: T0 + 5 * MIN, durationSeconds: 1800 },
			],
		});
		expect(result.running[0]?.duplicate).toEqual({ kind: "own" });
		expect(defaultSelection(result).has(workoutKey("a"))).toBe(false);
	});

	it("does not compare a run with a ride", () => {
		const result = review({
			workouts: [workout({ uuid: "a" })],
			activities: [{ sport: "cycling", occurredAt: T0, durationSeconds: 1800 }],
		});
		expect(result.running[0]?.duplicate).toBeUndefined();
	});

	it("keeps the Watch workout checked when another app has the same run", () => {
		const result = review({
			workouts: [
				workout({
					uuid: "strava",
					sourceName: "Strava",
					sourceBundleId: "com.strava.stravaride",
					productType: "iPhone15,2",
					start: T0 - MIN,
				}),
				workout({ uuid: "watch" }),
			],
		});
		const strava = result.running.find((r) => r.key === workoutKey("strava"));
		const watch = result.running.find((r) => r.key === workoutKey("watch"));
		expect(watch?.duplicate).toBeUndefined();
		expect(strava?.duplicate).toEqual({ kind: "watch", source: "Strava" });
		expect([...defaultSelection(result)]).toEqual([workoutKey("watch")]);
	});

	it("rounds heart rates to whole beats", () => {
		const result = review({
			workouts: [
				workout({ uuid: "a", averageHeartRate: 151.6, maxHeartRate: 176.4 }),
			],
		});
		expect(result.running[0]).toMatchObject({
			averageHeartRate: 152,
			maxHeartRate: 176,
		});
	});

	it("keeps the earliest weight of each local day, in kilograms", () => {
		const weights: HealthWeight[] = [
			{ uuid: "late", at: T0 + 3 * 60 * MIN, kg: 81.04, timeZone: AMS },
			{ uuid: "early", at: T0, kg: 82.37, timeZone: AMS },
			{ uuid: "next", at: T0 + DAY, kg: 81.1, timeZone: AMS },
		];
		const result = review({ weights });
		expect(result.weights.map((day) => day.weightKg)).toEqual([82.4, 81.1]);
		expect(result.weights[0]?.date).toBe(T0);
	});

	it("files a weight under the day where it was measured", () => {
		// 23:30 in New York is already the next day in Amsterdam.
		const at = Date.UTC(2026, 11, 16, 4, 30);
		expect(localDay(at, "America/New_York")).toBe("2026-12-15");
		expect(localDay(at, "Europe/Amsterdam")).toBe("2026-12-16");
		const result = review({
			weights: [
				{ uuid: "ny", at, kg: 80, timeZone: "America/New_York" },
				{
					uuid: "ams",
					at: at + 60 * MIN,
					kg: 81,
					timeZone: "Europe/Amsterdam",
				},
			],
		});
		expect(result.weights.map((day) => day.day)).toEqual([
			"2026-12-15",
			"2026-12-16",
		]);
	});

	it("reads only the kinds that are on", () => {
		const result = review({
			workouts: [workout({ uuid: "a" })],
			weights: [{ uuid: "w", at: T0, kg: 80 }],
			kinds: new Set(["weight"]),
		});
		expect(result.running).toEqual([]);
		expect(result.weights).toHaveLength(1);
	});
});

describe("import items", () => {
	const result = review({
		workouts: [
			workout({ uuid: "keep" }),
			workout({ uuid: "drop", start: T0 + DAY, end: T0 + DAY + MIN }),
		],
		activities: [
			{ sport: "running", occurredAt: T0 + 2 * DAY, durationSeconds: 60 },
		],
		weights: [{ uuid: "w", at: T0, kg: 80 }],
	});

	it("sends unchecked rows as skips", () => {
		const selected = new Set([workoutKey("keep")]);
		const items = reviewImportItems(result, selected);
		expect(items.map((item) => [item.kind, item.key])).toEqual([
			["skip", workoutKey("drop")],
			["workout", workoutKey("keep")],
			["skip", weightKey(localDay(T0))],
		]);
	});

	it("never sends a likely duplicate automatically", () => {
		const dup = review({
			workouts: [workout({ uuid: "a" })],
			activities: [{ sport: "running", occurredAt: T0, durationSeconds: 60 }],
		});
		expect(automaticImportItems(dup)).toEqual([]);
	});
});

describe("sendHealthImport", () => {
	const items: ImportItem[] = Array.from({ length: 120 }, (_, i) =>
		i % 4 === 0
			? { kind: "skip", key: `workout:s${i}` }
			: { kind: "weight", key: `weight:${i}`, date: T0, weightKg: 80 },
	);

	it("sends at most 50 items per batch", async () => {
		const send = jest.fn(async (batch: ImportItem[]) => ({
			saved: batch.filter((item) => item.kind !== "skip").length,
			skipped: 0,
			failed: 0,
		}));
		const outcome = await sendHealthImport(items, send);
		expect(send.mock.calls.map(([batch]) => batch.length)).toEqual([
			50, 50, 20,
		]);
		expect(outcome).toMatchObject({ saved: 90, total: 90, remaining: [] });
	});

	it("returns the failed batch and those after it", async () => {
		const send = jest
			.fn()
			.mockImplementationOnce(async (batch: ImportItem[]) => ({
				saved: batch.filter((item) => item.kind !== "skip").length,
				skipped: 0,
				failed: 0,
			}))
			.mockRejectedValueOnce(new Error("offline"));
		const outcome = await sendHealthImport(items, send);
		expect(send).toHaveBeenCalledTimes(2);
		expect(outcome.saved).toBe(37);
		expect(outcome.remaining).toEqual(items.slice(50));
	});
});
