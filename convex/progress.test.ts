/// <reference types="vite/client" />
import migrations from "@convex-dev/migrations/test";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");
const TUESDAY_W45 = Date.UTC(2026, 10, 3, 12);
/** Sunday of 2026-W45 in UTC; already Monday of W46 at UTC+1. */
const SUNDAY_LATE_W45 = Date.UTC(2026, 10, 8, 23, 30);

async function setup() {
	const t = convexTest(schema, modules);
	const alice = t.withIdentity({ subject: "alice" });
	const exerciseId = await alice.mutation(api.exercises.create, {
		name: "Press",
		muscleGroups: ["chest"],
		category: "compound",
		equipment: "barbell",
	});
	await t.run(async (ctx) => {
		const sessionId = await ctx.db.insert("workoutSessions", {
			userId: "alice",
			date: TUESDAY_W45,
			startTime: TUESDAY_W45,
			status: "completed",
		});
		const sets = [
			{ weight: 100, unit: "kg", setType: "working", loggedAt: TUESDAY_W45 },
			{ weight: 40, unit: "kg", setType: "warmup", loggedAt: TUESDAY_W45 },
			{ weight: 100, unit: "lbs", setType: "drop", loggedAt: SUNDAY_LATE_W45 },
		] as const;
		for (const [index, set] of sets.entries())
			await ctx.db.insert("sets", {
				userId: "alice",
				sessionId,
				exerciseId,
				setNumber: index + 1,
				reps: 5,
				...set,
			});
	});
	return { t, alice, exerciseId };
}

it("sums work volume in kg per week, without warm-ups", async () => {
	const { alice, exerciseId } = await setup();
	expect(
		await alice.query(api.progress.weeklyVolume, {
			exerciseId,
			utcOffsetMinutes: 0,
		}),
	).toEqual([{ week: "2026-W45", volume: 500 + 227 }]);
});

it("counts only completed sessions, as the 1RM trend does (APP-2072)", async () => {
	const { t, alice, exerciseId } = await setup();
	await t.run(async (ctx) => {
		for (const status of ["cancelled", "active"] as const) {
			const sessionId = await ctx.db.insert("workoutSessions", {
				userId: "alice",
				date: TUESDAY_W45,
				startTime: TUESDAY_W45,
				status,
			});
			await ctx.db.insert("sets", {
				userId: "alice",
				sessionId,
				exerciseId,
				setNumber: 1,
				reps: 10,
				weight: 100,
				unit: "kg",
				setType: "working",
				loggedAt: TUESDAY_W45,
			});
		}
	});
	expect(
		await alice.query(api.progress.weeklyVolume, {
			exerciseId,
			timeZone: "UTC",
			utcOffsetMinutes: 0,
		}),
	).toEqual([{ week: "2026-W45", volume: 500 + 227 }]);
});

it("buckets sets by the caller's calendar week", async () => {
	const { alice, exerciseId } = await setup();
	expect(
		await alice.query(api.progress.weeklyVolume, {
			exerciseId,
			utcOffsetMinutes: 60,
		}),
	).toEqual([
		{ week: "2026-W45", volume: 500 },
		{ week: "2026-W46", volume: 227 },
	]);
	await expect(
		alice.query(api.progress.weeklyVolume, {
			exerciseId,
			utcOffsetMinutes: 15 * 60,
		}),
	).rejects.toMatchObject({
		data: { code: "invalid", field: "utcOffsetMinutes" },
	});
});

it("requires sign-in for both calendar summaries", async () => {
	const t = convexTest(schema, modules);
	const calendar = { timeZone: "Europe/Amsterdam", utcOffsetMinutes: 60 };
	const error = { data: { code: "unauthenticated" } };
	await expect(
		t.query(api.progress.overview, { ...calendar, today: "2026-11-18" }),
	).rejects.toMatchObject(error);
	await expect(
		t.query(api.progress.weeklyVolume, { ...calendar, exerciseId: "press" }),
	).rejects.toMatchObject(error);
});

it("rejects unknown viewing zones", async () => {
	const { alice, exerciseId } = await setup();
	await expect(
		alice.query(api.progress.weeklyVolume, {
			exerciseId,
			timeZone: "Mars/Base",
		}),
	).rejects.toMatchObject({ data: { code: "invalid", field: "timeZone" } });
});

it("counts no work volume for a Personal Exercise measured in seconds", async () => {
	const { alice, exerciseId } = await setup();
	await alice.mutation(api.exercises.update, {
		id: exerciseId,
		name: "Press",
		muscleGroups: ["chest"],
		category: "compound",
		equipment: "barbell",
		measure: "seconds",
	});
	expect(await alice.query(api.progress.weeklyVolume, { exerciseId })).toEqual([
		{ week: "2026-W45", volume: 0 },
	]);
});

describe("overview", () => {
	/** Wednesday of 2026-W47; the four weeks before are W43–W46. */
	const TODAY = "2026-11-18";
	const at = (date: string, hour = 12) =>
		Date.parse(`${date}T${String(hour).padStart(2, "0")}:00:00Z`);

	async function account() {
		const t = convexTest(schema, modules);
		migrations.register(t);
		const alice = t.withIdentity({ subject: "alice" });
		const make = (name: string, muscleGroups: string[]) =>
			alice.mutation(api.exercises.create, {
				name,
				muscleGroups,
				category: "compound",
				equipment: "barbell",
			});
		const ids = {
			press: await make("Press", ["chest", "triceps"]),
			squat: await make("Squat", ["quads", "glutes"]),
			row: await make("Row", ["lats"]),
			curl: await make("Curl", ["biceps"]),
			dip: await make("Dip", ["chest"]),
			lunge: await make("Lunge", ["quads"]),
		};
		type Logged = {
			exercise: keyof typeof ids;
			weight?: number;
			reps?: number;
			setType?: "warmup" | "working";
			verified?: boolean;
			loggedAt?: number;
		};
		const session = (date: string, sets: Logged[], status = "completed") =>
			t.run(async (ctx) => {
				const sessionId = await ctx.db.insert("workoutSessions", {
					userId: "alice",
					date: at(date),
					startTime: at(date),
					status: status as "completed",
				});
				const setIds = [];
				for (const [index, set] of sets.entries())
					setIds.push(
						await ctx.db.insert("sets", {
							userId: "alice",
							sessionId,
							exerciseId: ids[set.exercise],
							setNumber: index + 1,
							reps: set.reps ?? 5,
							weight: set.weight ?? 100,
							unit: "kg",
							setType: set.setType ?? "working",
							performanceVerified: set.verified ?? true,
							loggedAt: set.loggedAt ?? at(date),
						}),
					);
				return setIds;
			});
		const overview = () =>
			alice.query(api.progress.overview, {
				today: TODAY,
				utcOffsetMinutes: 60,
			});
		return { t, alice, ids, session, overview };
	}

	it.each([
		[
			"Europe/Amsterdam",
			"2026-03-23",
			"+01:00",
			120,
			"2026-04-20",
			"2026-W12",
			"2026-W13",
		],
		[
			"Europe/Amsterdam",
			"2026-03-30",
			"+02:00",
			120,
			"2026-04-27",
			"2026-W13",
			"2026-W14",
		],
		[
			"Europe/Amsterdam",
			"2026-10-19",
			"+02:00",
			60,
			"2026-11-16",
			"2026-W42",
			"2026-W43",
		],
		[
			"Europe/Amsterdam",
			"2026-10-26",
			"+01:00",
			60,
			"2026-11-23",
			"2026-W43",
			"2026-W44",
		],
		[
			"Asia/Kolkata",
			"2026-03-23",
			"+05:30",
			330,
			"2026-04-20",
			"2026-W12",
			"2026-W13",
		],
	])(
		"splits %s sets at local midnight on %s",
		async (timeZone, monday, offset, utcOffsetMinutes, today, previous, first) => {
			const { alice, ids, session } = await account();
			const midnight = Date.parse(`${monday}T00:00:00${offset}`);
			await session(monday, [
				{ exercise: "press", loggedAt: midnight - 60000, weight: 40 },
				{ exercise: "press", loggedAt: midnight, weight: 60 },
			]);
			const calendar = { utcOffsetMinutes, timeZone };
			expect
				.soft(
					await alice.query(api.progress.weeklyVolume, {
						exerciseId: ids.press,
						...calendar,
					}),
				)
				.toEqual([
					{ week: previous, volume: 200 },
					{ week: first, volume: 300 },
				]);
			const result = await alice.query(api.progress.overview, {
				today,
				...calendar,
			});
			expect(result.muscleGroups).toEqual([
				{ group: "chest", sets: 0, average: 0.3 },
			]);
		},
	);

	it("shows nothing for an empty account", async () => {
		const { overview } = await account();
		expect(await overview()).toEqual({
			hasStrength: false,
			hasEndurance: false,
			muscleGroups: [],
			topLifts: [],
			records: [],
			bodyWeight: { points: [], latest: null },
		});
	});

	it("counts a completed session without sets as no strength history", async () => {
		const { session, overview } = await account();
		await session("2026-11-17", []);
		expect((await overview()).hasStrength).toBe(false);
	});

	it("counts working sets per primary muscle group against the 4-week average", async () => {
		const { session, overview } = await account();
		await session("2026-11-17", [
			{ exercise: "press" },
			{ exercise: "press" },
			{ exercise: "dip" },
			{ exercise: "press", setType: "warmup" },
			{ exercise: "row" },
		]);
		// W43–W46: 8 chest sets and 4 leg sets, an average of 2 and 1 a week.
		await session("2026-10-20", [{ exercise: "press" }, { exercise: "press" }]);
		await session("2026-11-03", [
			...Array.from({ length: 6 }, () => ({ exercise: "press" as const })),
			...Array.from({ length: 4 }, () => ({ exercise: "squat" as const })),
		]);
		// W42 is outside the average; a cancelled session never counts.
		await session("2026-10-13", [{ exercise: "press" }, { exercise: "curl" }]);
		await session("2026-11-16", [{ exercise: "press" }], "cancelled");

		const { muscleGroups, hasStrength } = await overview();
		expect(hasStrength).toBe(true);
		expect(muscleGroups).toEqual([
			{ group: "chest", sets: 3, average: 2 },
			{ group: "back", sets: 1, average: 0 },
			{ group: "legs", sets: 0, average: 1 },
		]);
	});

	it("picks the five most-trained loaded lifts with their best estimate per session", async () => {
		const { session, overview, ids } = await account();
		await session("2026-11-02", [
			{ exercise: "press", weight: 100, reps: 5 },
			{ exercise: "press", weight: 90, reps: 10 },
			{ exercise: "squat", weight: 140, reps: 1 },
			{ exercise: "row" },
			{ exercise: "curl" },
			{ exercise: "dip" },
			{ exercise: "lunge", verified: false },
			{ exercise: "lunge", verified: false },
			{ exercise: "lunge", verified: false },
		]);
		await session("2026-11-16", [
			{ exercise: "press", weight: 105, reps: 5 },
			{ exercise: "press", weight: 60, reps: 5, setType: "warmup" },
			{ exercise: "squat", weight: 150, reps: 1 },
			{ exercise: "row" },
			{ exercise: "dip" },
		]);

		const { topLifts } = await overview();
		// Unconfirmed sets never feed a lift; equal counts go to the most recent.
		expect(topLifts.map((lift) => [lift.exerciseId, lift.sets])).toEqual([
			[ids.press, 3],
			...[ids.squat, ids.row, ids.dip].sort().map((id) => [id, 2]),
			[ids.curl, 1],
		]);
		expect(topLifts[0]?.points).toEqual([
			{ date: at("2026-11-02"), valueKg: 120 },
			{ date: at("2026-11-16"), valueKg: 122.5 },
		]);
		expect(topLifts[1]?.points.map((point) => point.valueKg)).toEqual([
			140, 150,
		]);
	});

	it("lists the newest set-derived records with their set", async () => {
		const { t, session, overview, ids } = await account();
		const [press, squat, row, curl] = await session("2026-11-10", [
			{ exercise: "press", weight: 100, reps: 5 },
			{ exercise: "squat", weight: 150, reps: 1 },
			{ exercise: "row", weight: 80, reps: 8 },
			{ exercise: "curl", weight: 40, reps: 8 },
		]);
		await t.run(async (ctx) => {
			const record = (
				exerciseId: string,
				sourceSetId: typeof press,
				value: number,
				date: string,
				source: "actual" | "calculated",
			) =>
				ctx.db.insert("oneRepMaxes", {
					userId: "alice",
					exerciseId,
					value,
					unit: "kg",
					date: at(date),
					source,
					sourceSetId,
				});
			await record(
				ids.press,
				press as typeof press,
				116.7,
				"2026-11-10",
				"calculated",
			);
			// An equal later attempt must not move this best ahead of the squat.
			await record(ids.press, press, 116.7, "2026-11-16", "calculated");
			await record(
				ids.squat,
				squat as typeof press,
				150,
				"2026-11-12",
				"actual",
			);
			await record(
				ids.row,
				row as typeof press,
				101.3,
				"2026-11-01",
				"calculated",
			);
			await record(
				ids.curl,
				curl as typeof press,
				50.7,
				"2026-11-05",
				"calculated",
			);
			await ctx.db.insert("oneRepMaxes", {
				userId: "alice",
				exerciseId: ids.dip,
				value: 200,
				unit: "kg",
				date: at("2026-11-17"),
				source: "manual",
			});
		});

		const { records } = await overview();
		expect(records).toEqual([
			{
				exerciseId: ids.squat,
				kind: "measured",
				valueKg: 150,
				weight: 150,
				reps: 1,
				unit: "kg",
				date: at("2026-11-12"),
			},
			{
				exerciseId: ids.press,
				kind: "estimated",
				valueKg: 116.7,
				weight: 100,
				reps: 5,
				unit: "kg",
				date: at("2026-11-10"),
			},
			expect.objectContaining({ exerciseId: ids.curl }),
		]);
	});

	it("finds an older weigh-in behind newer measurements without a weight", async () => {
		const { t, overview } = await account();
		await t.run(async (ctx) => {
			await ctx.db.insert("bodyMetrics", {
				userId: "alice",
				date: at("2026-08-03", 8),
				weight: 85,
				unit: "kg",
			});
			for (let day = 1; day <= 30; day++)
				await ctx.db.insert("bodyMetrics", {
					userId: "alice",
					date: at("2026-08-04", 8) + day * 60_000,
					bodyFatPct: 18,
					unit: "kg",
				});
		});
		expect((await overview()).bodyWeight.latest).toEqual({
			date: at("2026-08-03", 8),
			weight: 85,
			unit: "kg",
		});
	});

	it("finds the latest weigh-in past ties, split days and many rows without a weight", async () => {
		const { t, overview } = await account();
		const fat = (date: number) => ({
			userId: "alice",
			date,
			bodyFatPct: 18,
			unit: "kg" as const,
		});
		// A manual weigh-in outranks a later Health one on the same local day,
		// and a weigh-in sharing its time with newer rows is still found.
		const morning = at("2026-08-03", 6);
		await t.run(async (ctx) => {
			await ctx.db.insert("bodyMetrics", {
				userId: "alice",
				date: morning,
				weight: 85,
				unit: "kg",
			});
			await ctx.db.insert("bodyMetrics", {
				userId: "alice",
				date: at("2026-08-03", 20),
				weight: 90,
				unit: "kg",
				source: "appleHealth",
			});
			for (let row = 0; row < 120; row++)
				await ctx.db.insert("bodyMetrics", fat(at("2026-08-03", 20)));
			for (let row = 0; row < 600; row++)
				await ctx.db.insert(
					"bodyMetrics",
					fat(at("2026-08-10") + row * 60_000),
				);
		});
		expect((await overview()).bodyWeight.latest).toEqual({
			date: morning,
			weight: 85,
			unit: "kg",
		});
	});

	it("finds a weigh-in on a day crowded past the read cap", async () => {
		const { t, overview } = await account();
		const fat = (date: number) => ({
			userId: "alice",
			date,
			bodyFatPct: 18,
			unit: "kg" as const,
		});
		// A recent day with 999 rows besides its weigh-in, and an older
		// weigh-in after 1,000 earlier rows on its day.
		await t.run(async (ctx) => {
			await ctx.db.insert("bodyMetrics", {
				userId: "alice",
				date: at("2026-09-20", 9),
				weight: 84,
				unit: "kg",
			});
			for (let row = 0; row < 1000; row++)
				await ctx.db.insert("bodyMetrics", fat(at("2026-09-20", 6) + row));
		});
		expect((await overview()).bodyWeight.latest?.weight).toBe(84);
		await t.run(async (ctx) => {
			await ctx.db.insert("bodyMetrics", {
				userId: "alice",
				date: at("2026-11-17", 7),
				weight: 82,
				unit: "kg",
			});
			for (let row = 0; row < 999; row++)
				await ctx.db.insert("bodyMetrics", fat(at("2026-11-17", 8) + row));
		});
		expect((await overview()).bodyWeight.latest?.weight).toBe(82);
	});

	it("keeps a recent record behind many older or manual records written later", async () => {
		const { t, session, overview, ids } = await account();
		const [press] = await session("2026-11-16", [
			{ exercise: "press", weight: 100, reps: 5 },
		]);
		const [squat] = await session("2026-06-01", [
			{ exercise: "squat", weight: 100, reps: 5 },
		]);
		await t.run(async (ctx) => {
			await ctx.db.insert("oneRepMaxes", {
				userId: "alice",
				exerciseId: ids.press,
				value: 116.7,
				unit: "kg",
				date: at("2026-11-16"),
				source: "calculated",
				sourceSetId: press,
			});
			for (let row = 0; row < 4100; row++)
				await ctx.db.insert("oneRepMaxes", {
					userId: "alice",
					exerciseId: ids.press,
					value: 90,
					unit: "kg",
					date: at("2026-01-01"),
					source: "manual",
				});
			for (let row = 0; row < 1100; row++)
				await ctx.db.insert("oneRepMaxes", {
					userId: "alice",
					exerciseId: ids.squat,
					value: 100 + row / 100,
					unit: "kg",
					date: at("2026-06-01"),
					source: "calculated",
					sourceSetId: squat,
				});
		});
		const { records } = await overview();
		expect(records[1]).toMatchObject({
			exerciseId: ids.squat,
			valueKg: 110.99,
		});
		expect(records[0]).toMatchObject({
			exerciseId: ids.press,
			valueKg: 116.7,
		});
	});

	it("draws six weeks of counted weigh-ins and keeps an older latest weight", async () => {
		const { t, overview } = await account();
		const weigh = (date: string, weight: number, appleHealth = false) =>
			t.run((ctx) =>
				ctx.db.insert("bodyMetrics", {
					userId: "alice",
					date: at(date, 8),
					weight,
					unit: "kg",
					...(appleHealth ? { source: "appleHealth" as const } : {}),
				}),
			);
		await weigh("2026-09-01", 84);
		expect((await overview()).bodyWeight).toEqual({
			points: [],
			latest: { date: at("2026-09-01", 8), weight: 84, unit: "kg" },
		});

		await weigh("2026-10-20", 82.4);
		await weigh("2026-11-17", 81.1);
		await weigh("2026-11-17", 80, true);
		const { bodyWeight } = await overview();
		expect(bodyWeight.points.map((point) => point.weight)).toEqual([
			82.4, 81.1,
		]);
		expect(bodyWeight.latest?.weight).toBe(81.1);
	});

	it("rejects a malformed day", async () => {
		const { alice } = await account();
		await expect(
			alice.query(api.progress.overview, {
				today: "2026-02-30",
				utcOffsetMinutes: 0,
			}),
		).rejects.toMatchObject({ data: { code: "invalid", field: "today" } });
	});
});
