import {
	bestEffortRank,
	ENDURANCE_SPORTS,
	type EnduranceSport,
	normalizePersonalFood,
	personalFoodSnapshot,
	SET_TYPES,
	shiftIsoDate,
} from "@foundry/core";
import { SHIPPED_EXERCISES } from "@foundry/core/exercises";
import type { MutationCtx } from "../_generated/server";
import { insertMetric } from "../bodyMetrics";
import { changeCount } from "../nutritionDrafts";
import { assertIsoDate, bumpDayRevision } from "./diaryDays";
import { appError } from "./errors";
import { exerciseOneRepMaxes, exerciseSets } from "./exerciseCatalog";
import { libraryIndexFields } from "./nutritionLibraryIndex";
import { pruneRotation } from "./rotation";
import {
	performanceReference,
	recalcStrengthReferences,
} from "./strengthReferences";

const DAY = 86_400_000;

const ACTIVITY_TITLES: Record<EnduranceSport, string> = {
	running: "Test: Easy run",
	cycling: "Test: Weekend ride",
};

/** Far above one baseline, so a bounded read still sees every test row. */
const MARKED_LIMIT = 1000;

const TEST = { isTestData: true } as const;

/** The caller's rows of one marked table, read through `by_user_test_data`. */
async function bounded<T>(query: { take(n: number): Promise<T[]> }) {
	const rows = await query.take(MARKED_LIMIT + 1);
	if (rows.length > MARKED_LIMIT) throw appError("tooLarge");
	return rows;
}

/**
 * Removes the caller's test data: rows marked `isTestData` and what hangs off
 * them (a session's sets, an Activity's details, a reading's body history),
 * then recomputes what they fed. Real records, the caller's and everyone
 * else's, are never read for deletion. Library records become tombstones, as
 * a removal in the app does, so devices holding them learn they are gone.
 * Returns the ids of those library records, for devices to read back.
 */
export async function clearTestData(ctx: MutationCtx, userId: string) {
	const exercisesToRecalc = new Set<string>();
	const libraryIds: string[] = [];

	const dates = new Set<string>();
	for (const row of await bounded(
		ctx.db
			.query("nutritionDiaryEntries")
			.withIndex("by_user_test_data", (q) =>
				q.eq("userId", userId).eq("isTestData", true),
			),
	)) {
		dates.add(row.date);
		await ctx.db.delete(row._id);
	}
	for (const date of dates) await bumpDayRevision(ctx, userId, date);

	for (const row of await bounded(
		ctx.db
			.query("nutritionCaptureDrafts")
			.withIndex("by_user_test_data", (q) =>
				q.eq("userId", userId).eq("isTestData", true),
			),
	)) {
		if (!row.deleted) await changeCount(ctx, userId, row.date, -1);
		await ctx.db.delete(row._id);
	}

	for (const row of await bounded(
		ctx.db
			.query("nutritionLibraryRecords")
			.withIndex("by_user_test_data", (q) =>
				q.eq("userId", userId).eq("isTestData", true),
			),
	)) {
		if (row.deleted) continue;
		libraryIds.push(row.recordId);
		await ctx.db.replace(row._id, {
			userId,
			recordId: row.recordId,
			recordKind: row.recordKind,
			revision: row.revision + 1,
			deleted: true,
			updatedAt: Date.now(),
			...libraryIndexFields(row.recordKind),
			...TEST,
		});
	}

	for (const row of await bounded(
		ctx.db
			.query("nutritionGoalVersions")
			.withIndex("by_user_test_data", (q) =>
				q.eq("userId", userId).eq("isTestData", true),
			),
	))
		await ctx.db.delete(row._id);

	for (const row of await bounded(
		ctx.db
			.query("bodyMetrics")
			.withIndex("by_user_test_data", (q) =>
				q.eq("userId", userId).eq("isTestData", true),
			),
	)) {
		for (const table of ["bodyWeights", "bodyFatReadings"] as const) {
			const reading = await ctx.db
				.query(table)
				.withIndex("by_metric", (q) => q.eq("metricId", row._id))
				.unique();
			if (reading) await ctx.db.delete(reading._id);
		}
		await ctx.db.delete(row._id);
	}

	for (const row of await bounded(
		ctx.db
			.query("activities")
			.withIndex("by_user_test_data", (q) =>
				q.eq("userId", userId).eq("isTestData", true),
			),
	)) {
		const detail = await ctx.db
			.query("enduranceActivityDetails")
			.withIndex("by_activity", (q) => q.eq("activityId", row._id))
			.unique();
		if (detail) await ctx.db.delete(detail._id);
		await ctx.db.delete(row._id);
	}

	for (const row of await bounded(
		ctx.db
			.query("workoutSessions")
			.withIndex("by_user_test_data", (q) =>
				q.eq("userId", userId).eq("isTestData", true),
			),
	)) {
		const sets = await ctx.db
			.query("sets")
			.withIndex("by_session", (q) => q.eq("sessionId", row._id))
			.collect();
		for (const set of sets) {
			exercisesToRecalc.add(set.exerciseId);
			await ctx.db.delete(set._id);
		}
		await ctx.db.delete(row._id);
	}

	for (const row of await bounded(
		ctx.db
			.query("oneRepMaxes")
			.withIndex("by_user_test_data", (q) =>
				q.eq("userId", userId).eq("isTestData", true),
			),
	)) {
		exercisesToRecalc.add(row.exerciseId);
		await ctx.db.delete(row._id);
	}

	for (const row of await bounded(
		ctx.db
			.query("routines")
			.withIndex("by_user_test_data", (q) =>
				q.eq("userId", userId).eq("isTestData", true),
			),
	)) {
		await ctx.db.delete(row._id);
		await pruneRotation(ctx, userId, row._id);
	}

	for (const row of await bounded(
		ctx.db
			.query("exercises")
			.withIndex("by_user_test_data", (q) =>
				q.eq("userId", userId).eq("isTestData", true),
			),
	)) {
		// Real sets logged on a test exercise keep it, so they stay readable.
		if ((await exerciseSets(ctx, userId, row._id)).length > 0) continue;
		for (const reference of await exerciseOneRepMaxes(ctx, userId, row._id))
			await ctx.db.delete(reference._id);
		await ctx.db.delete(row._id);
		exercisesToRecalc.delete(row._id);
	}

	for (const exerciseId of exercisesToRecalc)
		await recalcStrengthReferences(ctx, userId, exerciseId);
	return libraryIds;
}

/**
 * Replaces the caller's earlier test data with a fresh baseline ending
 * `today`, next to their real data. One transaction, so a rejected load never
 * leaves half a set. Returns the library record ids it changed.
 */
export async function loadTestData(
	ctx: MutationCtx,
	userId: string,
	today: string,
) {
	assertIsoDate(today, "today");
	const cleared = await clearTestData(ctx, userId);
	const written = await loadTestDataBaseline(ctx, userId, today);
	return [...new Set([...cleared, ...written])];
}

export async function loadTestDataBaseline(
	ctx: MutationCtx,
	userId: string,
	today: string,
) {
	const now = Date.now();
	const at = (daysAgo: number) => now - daysAgo * DAY;
	const date = (daysAgo: number) => shiftIsoDate(today, -daysAgo);
	const exercise = SHIPPED_EXERCISES.find(
		(item) => item.equipment === "barbell",
	);
	if (!exercise) throw new Error("Shipped barbell exercise unavailable");
	const personalId = await ctx.db.insert("exercises", {
		...TEST,
		userId,
		name: "Test: Paused press",
		muscleGroups: ["chest"],
		category: "compound",
		equipment: "barbell",
		isDefault: false,
	});
	const exercises = [exercise._id, personalId].map((exerciseId) => ({
		exerciseId,
		defaultSets: 3,
		defaultReps: 5,
		defaultWeight: 60,
	}));
	const routineId = await ctx.db.insert("routines", {
		...TEST,
		userId,
		name: "Test: Strength A",
		exercises,
	});
	await ctx.db.insert("routines", {
		...TEST,
		userId,
		name: "Test: Strength B",
		exercises: exercises.slice(1),
	});
	for (const daysAgo of [0, 3, 7, 10, 14, 20]) {
		const sessionId = await ctx.db.insert("workoutSessions", {
			...TEST,
			userId,
			routineId,
			name: "Test: Strength",
			date: at(daysAgo),
			startTime: at(daysAgo) - 3_600_000,
			endTime: at(daysAgo),
			status: "completed",
			exercises: exercises.map((item) => ({
				exerciseId: item.exerciseId,
				plannedSets: [
					{ reps: 5, weight: 60, unit: "kg", percentOfOneRepMax: null },
				],
			})),
		});
		for (const [index, setType] of SET_TYPES.entries()) {
			const set = {
				userId,
				sessionId,
				exerciseId: exercise._id,
				setNumber: index + 1,
				reps: index === 1 && daysAgo === 0 ? 1 : 5,
				weight: index === 0 ? 20 : 60,
				unit: "kg" as const,
				setType,
				loggedAt: at(daysAgo),
				performanceVerified: true,
			};
			await ctx.db.insert("sets", {
				...set,
				...(await performanceReference(ctx, userId, set)),
			});
		}
	}
	await recalcStrengthReferences(ctx, userId, exercise._id);
	await ctx.db.insert("oneRepMaxes", {
		...TEST,
		userId,
		exerciseId: exercise._id,
		value: 75,
		unit: "kg",
		date: at(1),
		source: "manual",
	});
	for (const [index, sport] of ENDURANCE_SPORTS.entries()) {
		const activityId = await ctx.db.insert("activities", {
			...TEST,
			userId,
			clientEntryId: `test-${sport}`,
			sport,
			occurredAt: at(2 + index * 3),
			durationSeconds: 1800 + index * 1800,
			title: ACTIVITY_TITLES[sport],
			createdAt: now,
			updatedAt: now,
		});
		const distanceMeters = index === 0 ? 5000 : 25000;
		await ctx.db.insert("enduranceActivityDetails", {
			userId,
			activityId,
			distanceMeters,
			environment: "outdoor",
			effort: 5,
			...bestEffortRank({
				sport,
				occurredAt: at(2 + index * 3),
				distanceMeters,
				durationSeconds: 1800 + index * 1800,
			}),
		});
	}
	for (const daysAgo of [0, 10, 20])
		await insertMetric(ctx, {
			...TEST,
			userId,
			date: at(daysAgo),
			weight: 75 + daysAgo / 20,
			unit: "kg",
			bodyFatPct: 18,
		});

	const nutrients = {
		energy: { kind: "value", amount: 200 },
		protein: { kind: "value", amount: 12 },
		carbs: { kind: "value", amount: 25 },
		fat: { kind: "value", amount: 6 },
		saturatedFat: { kind: "value", amount: 0 },
		fibre: { kind: "absent" },
		sugars: { kind: "trace" },
		salt: { kind: "value", amount: 0.2 },
	} as const;
	const food = normalizePersonalFood({
		id: "test-oats",
		name: { en: "Test: Breakfast oats", nl: "Test: Ontbijthavermout" },
		baseUnit: "g",
		nutrients,
		servings: [
			{ label: { en: "Small bowl", nl: "Kleine kom" }, amount: 50 },
			{ label: { en: "Large bowl", nl: "Grote kom" }, amount: 100 },
		],
		provenance: {
			recordOrigin: "personal",
			nutritionSource: "manual",
			locallyEdited: false,
		},
		createdAt: now,
		updatedAt: now,
	});
	const soup = normalizePersonalFood({
		...food,
		id: "test-soup",
		name: { en: "Test: Estimated soup", nl: "Test: Geschatte soep" },
		classification: "recipe",
		estimated: true,
		baseUnit: "serving",
		nutritionBasis: { kind: "perServing", label: { en: "Bowl", nl: "Kom" } },
		servings: [],
	});
	const shipped = {
		id: "shipped:potatoes-raw" as const,
		name: { en: "Potatoes raw", nl: "Aardappelen rauw" },
	};
	const fork = normalizePersonalFood({
		...food,
		id: "test-fork",
		name: { en: `Test: ${shipped.name.en}`, nl: `Test: ${shipped.name.nl}` },
		provenance: {
			...food.provenance,
			forkedFrom: shipped.id,
			locallyEdited: true,
		},
	});
	const snapshot = personalFoodSnapshot(food, { quantity: 1 });
	const combo = {
		id: "test-breakfast",
		name: "Test: Breakfast / Ontbijt",
		createdAt: now,
		updatedAt: now,
		parts: [
			{
				id: "oats",
				reference: { kind: "personal", foodId: food.id },
				snapshot,
			},
		],
	};
	const libraryIds: string[] = [];
	for (const item of [food, soup, fork, combo]) {
		libraryIds.push(item.id);
		const recordKind: "combo" | "food" = item === combo ? "combo" : "food";
		// The current source differs from the historical snapshot deliberately.
		const payload = JSON.stringify(
			item === food
				? {
						...food,
						nutrients: {
							...food.nutrients,
							energy: { kind: "value", amount: 250 },
						},
					}
				: item,
		);
		const earlier = await ctx.db
			.query("nutritionLibraryRecords")
			.withIndex("by_user_and_record", (q) =>
				q.eq("userId", userId).eq("recordId", item.id),
			)
			.unique();
		// Only an earlier test record (by now a tombstone) may hold a test id.
		if (earlier && !earlier.isTestData) throw appError("invalid", "recordId");
		const record = {
			...TEST,
			userId,
			recordId: item.id,
			recordKind,
			payload,
			revision: (earlier?.revision ?? 0) + 1,
			deleted: false,
			updatedAt: now,
			...libraryIndexFields(recordKind, payload),
		};
		if (earlier) await ctx.db.replace(earlier._id, record);
		else await ctx.db.insert("nutritionLibraryRecords", record);
	}
	for (const daysAgo of [0, 2, 3, 7, 10, 14, 20]) {
		await ctx.db.insert("nutritionDiaryEntries", {
			...TEST,
			userId,
			...snapshot,
			clientEntryId: `test-breakfast-${daysAgo}`,
			date: date(daysAgo),
			meal: "breakfast",
			loggedAt: at(daysAgo),
			comboGroup: {
				id: `test-group-${daysAgo}`,
				comboId: combo.id,
				name: combo.name,
			},
		});
		if (daysAgo > 0)
			await ctx.db.insert("nutritionDiaryEntries", {
				...TEST,
				userId,
				...personalFoodSnapshot(soup, { quantity: 1 }),
				clientEntryId: `test-soup-${daysAgo}`,
				date: date(daysAgo),
				meal: "dinner",
				loggedAt: at(daysAgo),
			});
	}
	await ctx.db.insert("nutritionDiaryEntries", {
		...TEST,
		userId,
		...snapshot,
		clientEntryId: "test-unavailable",
		name: {
			en: "Test: Unavailable food",
			nl: "Test: Niet beschikbaar voedingsmiddel",
		},
		provenance: {
			source: "personal",
			sourceId: "test-removed-food",
			nutritionSource: "manual",
			locallyEdited: false,
		},
		date: date(2),
		meal: "lunch",
		loggedAt: at(2),
	});
	// Devices holding one of these days refresh it.
	for (const daysAgo of [0, 2, 3, 7, 10, 14, 20])
		await bumpDayRevision(ctx, userId, date(daysAgo));
	// Goal versions decide every date after them, so test goals never displace
	// real ones: they load only into an account without goals.
	const hasGoals =
		(await ctx.db
			.query("nutritionGoalVersions")
			.withIndex("by_user", (q) => q.eq("userId", userId))
			.first()) ||
		(await ctx.db
			.query("nutritionGoals")
			.withIndex("by_user", (q) => q.eq("userId", userId))
			.first());
	for (const [daysAgo, target] of hasGoals
		? []
		: [
				[21, 100],
				[5, 130],
			])
		await ctx.db.insert("nutritionGoalVersions", {
			...TEST,
			userId,
			effectiveFrom: date(daysAgo),
			goals: [{ nutrient: "protein", direction: "min", target }],
			...(daysAgo === 21 ? { referenceGoals: [] } : {}),
		});
	const capture = await ctx.db
		.query("nutritionCaptureDrafts")
		.withIndex("by_user_and_record", (q) =>
			q.eq("userId", userId).eq("recordId", "test-capture"),
		)
		.unique();
	if (capture) throw appError("invalid", "recordId");
	await ctx.db.insert("nutritionCaptureDrafts", {
		...TEST,
		userId,
		recordId: "test-capture",
		date: date(0),
		meal: "lunch",
		note: "Test: Sandwich and an apple / Boterham en een appel",
		deleted: false,
		createdAt: now,
		updatedAt: now,
	});
	await changeCount(ctx, userId, date(0), 1);
	return libraryIds;
}
