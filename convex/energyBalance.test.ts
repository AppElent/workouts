/// <reference types="vite/client" />
import { shiftIsoDate } from "@foundry/core";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

// Friday; next Monday is 2027-01-04.
const today = "2027-01-01";
const offset = 60;

function entry(date: string, energy: number) {
	const clientEntryId = `${date}-entry`;
	return {
		operationId: clientEntryId,
		expectedSubject: "alice",
		operation: {
			kind: "create" as const,
			entry: {
				date,
				meal: "lunch" as const,
				name: { en: "Test food", nl: "Testvoeding" },
				serving: { en: "Gram (g) × 100", nl: "Gram (g) × 100" },
				quantity: 100,
				amount: 100,
				baseUnit: "g" as const,
				clientEntryId,
				nutrients: {
					energy: { kind: "value" as const, amount: energy },
					protein: { kind: "value" as const, amount: 100 },
					carbs: { kind: "value" as const, amount: 0 },
					fat: { kind: "value" as const, amount: 0 },
					saturatedFat: { kind: "value" as const, amount: 0 },
					fibre: { kind: "value" as const, amount: 0 },
					sugars: { kind: "value" as const, amount: 0 },
					salt: { kind: "value" as const, amount: 0 },
				},
				provenance: { source: "oneOff" as const },
			},
		},
	};
}

/** Noon local time on a date, as the phone stores it. */
function noon(date: string) {
	return Date.parse(`${date}T12:00:00Z`) - offset * 60_000;
}

async function seed(
	t: ReturnType<typeof convexTest>,
	{ days, weighIns }: { days: number; weighIns: number },
) {
	const alice = t.withIdentity({ subject: "alice" });
	for (let index = 1; index <= days; index++)
		await alice.mutation(
			api.nutritionDiary.applyOperation,
			entry(shiftIsoDate(today, -index), 2400),
		);
	for (let index = 0; index < weighIns; index++)
		await alice.mutation(api.bodyMetrics.add, {
			date: noon(shiftIsoDate(today, -(2 + index * 2))),
			weight: 80,
			unit: "kg",
		});
	return alice;
}

describe("energyBalance", () => {
	// Accept checks `today` against the server clock: noon on `today` locally.
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(noon(today));
	});
	afterEach(() => vi.useRealTimers());

	it("requires authentication", async () => {
		const t = convexTest(schema, modules);
		await expect(
			t.query(api.energyBalance.checkIn, { today, utcOffsetMinutes: offset }),
		).rejects.toMatchObject({ data: { code: "unauthenticated" } });
		await expect(
			t.mutation(api.energyBalance.setDayCounted, {
				date: today,
				counted: false,
			}),
		).rejects.toMatchObject({ data: { code: "unauthenticated" } });
	});

	it("says what is missing with too little data", async () => {
		const t = convexTest(schema, modules);
		const alice = await seed(t, { days: 6, weighIns: 2 });
		const result = await alice.query(api.energyBalance.checkIn, {
			today,
			utcOffsetMinutes: offset,
		});
		expect(result).toMatchObject({
			estimate: {
				status: "notEnoughData",
				completeDays: 6,
				weighInDays: 2,
				missing: { completeDays: 4, weighIns: 2 },
			},
			weighedInToday: false,
			todayWeight: null,
			effectiveFrom: "2027-01-04",
			currentTarget: null,
			applied: false,
		});
	});

	it("an unmarked day stops counting and can count again", async () => {
		const t = convexTest(schema, modules);
		const alice = await seed(t, { days: 10, weighIns: 4 });
		const read = () =>
			alice.query(api.energyBalance.checkIn, {
				today,
				utcOffsetMinutes: offset,
			});
		expect((await read()).estimate).toMatchObject({
			status: "ready",
			completeDays: 10,
			expenditure: 2400,
		});
		const date = shiftIsoDate(today, -3);
		await alice.mutation(api.energyBalance.setDayCounted, {
			date,
			counted: false,
		});
		// Twice is the same as once.
		await alice.mutation(api.energyBalance.setDayCounted, {
			date,
			counted: false,
		});
		expect((await read()).estimate).toMatchObject({
			status: "notEnoughData",
			completeDays: 9,
		});
		const week = await alice.query(api.nutritionReview.week, {
			startDate: "2026-12-28",
		});
		expect(week.days.find((day) => day.date === date)?.excluded).toBe(true);
		await alice.mutation(api.energyBalance.setDayCounted, {
			date,
			counted: true,
		});
		expect((await read()).estimate).toMatchObject({ completeDays: 10 });
		// Bob's view is his own.
		const bob = t.withIdentity({ subject: "bob" });
		expect(
			(
				await bob.query(api.energyBalance.checkIn, {
					today,
					utcOffsetMinutes: offset,
				})
			).estimate,
		).toMatchObject({ completeDays: 0, weighInDays: 0 });
	});

	it("keeps legacy nutrient goals when Accept creates the first goal version", async () => {
		const t = convexTest(schema, modules);
		const alice = await seed(t, { days: 14, weighIns: 6 });
		const nutrients = [
			{ nutrient: "protein", direction: "min", target: 120 },
			{ nutrient: "fibre", direction: "min", target: 30 },
		] as const;
		const legacy = [
			...nutrients,
			{ nutrient: "energy", direction: "max", target: 2000 },
		] as const;
		await t.run(async (ctx) => {
			for (const goal of legacy)
				await ctx.db.insert("nutritionGoals", { userId: "alice", ...goal });
		});
		await alice.mutation(api.energyBalance.accept, {
			today,
			utcOffsetMinutes: offset,
			proposedTarget: 2400,
		});
		const goalsOn = (date: string) =>
			alice.query(api.nutritionGoals.forDate, { date });
		expect(await goalsOn(today)).toMatchObject({
			basis: "reference",
			goals: legacy,
		});
		expect(await goalsOn("2027-01-04")).toMatchObject({
			basis: "effective",
			goals: [
				...nutrients,
				{ nutrient: "energy", direction: "max", target: 2400 },
			],
		});
	});

	it("Accept writes a goal version from next Monday and keeps this week's goals", async () => {
		const t = convexTest(schema, modules);
		const alice = await seed(t, { days: 14, weighIns: 6 });
		await alice.mutation(api.nutritionGoals.replace, {
			effectiveFrom: "2026-12-01",
			goals: [
				{ nutrient: "energy", direction: "max", target: 2000 },
				{ nutrient: "protein", direction: "min", target: 120 },
			],
		});
		await alice.mutation(api.energyBalance.setGoalRate, { goalRate: -0.25 });
		const before = await alice.query(api.energyBalance.checkIn, {
			today,
			utcOffsetMinutes: offset,
		});
		expect(before).toMatchObject({
			goalRate: -0.25,
			currentTarget: 2000,
			applied: false,
			estimate: { status: "ready", proposedTarget: 2130 },
		});
		await expect(
			alice.mutation(api.energyBalance.accept, {
				today,
				utcOffsetMinutes: offset,
				proposedTarget: 2500,
			}),
		).rejects.toMatchObject({ data: { code: "operationConflict" } });
		expect(
			await alice.mutation(api.energyBalance.accept, {
				today,
				utcOffsetMinutes: offset,
				proposedTarget: 2130,
			}),
		).toEqual({ effectiveFrom: "2027-01-04", target: 2130 });
		expect(
			await alice.query(api.nutritionGoals.forDate, { date: "2027-01-04" }),
		).toMatchObject({
			effectiveFrom: "2027-01-04",
			goals: [
				{ nutrient: "protein", direction: "min", target: 120 },
				{ nutrient: "energy", direction: "max", target: 2130 },
			],
		});
		expect(
			await alice.query(api.nutritionGoals.forDate, { date: today }),
		).toMatchObject({
			effectiveFrom: "2026-12-01",
			goals: [
				{ nutrient: "energy", direction: "max", target: 2000 },
				{ nutrient: "protein", direction: "min", target: 120 },
			],
		});
		expect(
			await alice.query(api.energyBalance.checkIn, {
				today,
				utcOffsetMinutes: offset,
			}),
		).toMatchObject({ applied: true, currentTarget: 2130 });
		// Logging more moves the estimate; the accepted week stays applied.
		await alice.mutation(
			api.nutritionDiary.applyOperation,
			entry(shiftIsoDate(today, -20), 1850),
		);
		const after = await alice.query(api.energyBalance.checkIn, {
			today,
			utcOffsetMinutes: offset,
		});
		expect(after.estimate).toMatchObject({ status: "ready" });
		expect(after.estimate).not.toMatchObject({ proposedTarget: 2130 });
		expect(after.applied).toBe(true);
	});

	it("a second Accept for the same week, from another device, writes nothing", async () => {
		const t = convexTest(schema, modules);
		const alice = await seed(t, { days: 14, weighIns: 6 });
		const { estimate } = await alice.query(api.energyBalance.checkIn, {
			today,
			utcOffsetMinutes: offset,
		});
		if (estimate.status !== "ready") throw new Error("expected a proposal");
		const first = await alice.mutation(api.energyBalance.accept, {
			today,
			utcOffsetMinutes: offset,
			proposedTarget: estimate.proposedTarget,
		});
		// The phone logs more, so the web's open card holds an old proposal.
		await alice.mutation(
			api.nutritionDiary.applyOperation,
			entry(shiftIsoDate(today, -20), 1850),
		);
		const versions = () =>
			t.run((ctx) => ctx.db.query("nutritionGoalVersions").collect());
		const before = await versions();
		expect(
			await alice.mutation(api.energyBalance.accept, {
				today,
				utcOffsetMinutes: offset,
				proposedTarget: estimate.proposedTarget,
			}),
		).toEqual(first);
		expect(await versions()).toEqual(before);
	});

	describe("around midnight from two time zones", () => {
		// Sunday 23:30 UTC: London is still on Sunday, Amsterdam on Monday.
		const london = { today: "2027-01-03", utcOffsetMinutes: 0 };
		const amsterdam = { today: "2027-01-04", utcOffsetMinutes: 60 };
		async function setUp() {
			const t = convexTest(schema, modules);
			const alice = await seed(t, { days: 14, weighIns: 6 });
			vi.setSystemTime(Date.parse("2027-01-03T23:30:00Z"));
			const propose = async (device: typeof london) => {
				const { estimate } = await alice.query(
					api.energyBalance.checkIn,
					device,
				);
				if (estimate.status !== "ready") throw new Error("expected a proposal");
				return { ...device, proposedTarget: estimate.proposedTarget };
			};
			const versions = () =>
				t.run((ctx) => ctx.db.query("nutritionGoalVersions").collect());
			return {
				alice,
				versions,
				londonCard: await propose(london),
				amsterdamCard: await propose(amsterdam),
			};
		}

		it("the earlier device follows the later week once it is applied", async () => {
			const { alice, versions, londonCard, amsterdamCard } = await setUp();
			const later = await alice.mutation(
				api.energyBalance.accept,
				amsterdamCard,
			);
			expect(later.effectiveFrom).toBe("2027-01-11");
			expect(
				await alice.query(api.energyBalance.checkIn, london),
			).toMatchObject({
				effectiveFrom: "2027-01-11",
				applied: true,
				currentTarget: later.target,
			});
			const before = await versions();
			expect(
				await alice.mutation(api.energyBalance.accept, londonCard),
			).toEqual(later);
			expect(await versions()).toEqual(before);
		});

		it("a stale card never writes the later week once its goal is removed", async () => {
			const { alice, versions, londonCard, amsterdamCard } = await setUp();
			await alice.mutation(api.energyBalance.accept, amsterdamCard);
			await alice.mutation(api.nutritionGoals.replace, {
				effectiveFrom: "2027-01-11",
				goals: [{ nutrient: "protein", direction: "min", target: 140 }],
			});
			const before = await versions();
			await expect(
				alice.mutation(api.energyBalance.accept, londonCard),
			).rejects.toThrow(/operationConflict/);
			expect(await versions()).toEqual(before);
		});

		it("an applied earlier week never blocks or overwrites the later one", async () => {
			const { alice, versions, londonCard, amsterdamCard } = await setUp();
			const first = await alice.mutation(api.energyBalance.accept, londonCard);
			expect(first.effectiveFrom).toBe("2027-01-04");
			const later = await alice.mutation(
				api.energyBalance.accept,
				amsterdamCard,
			);
			expect(later.effectiveFrom).toBe("2027-01-11");
			const before = await versions();
			expect(
				await alice.mutation(api.energyBalance.accept, londonCard),
			).toEqual(later);
			expect(await versions()).toEqual(before);
		});
	});

	it("offers the check-in again once its calorie goal is removed", async () => {
		const t = convexTest(schema, modules);
		const alice = await seed(t, { days: 14, weighIns: 6 });
		const device = { today, utcOffsetMinutes: offset };
		const { estimate } = await alice.query(api.energyBalance.checkIn, device);
		if (estimate.status !== "ready") throw new Error("expected a proposal");
		const card = { ...device, proposedTarget: estimate.proposedTarget };
		await alice.mutation(api.energyBalance.accept, card);
		await alice.mutation(api.nutritionGoals.replace, {
			effectiveFrom: "2027-01-04",
			goals: [{ nutrient: "protein", direction: "min", target: 140 }],
		});
		const view = await alice.query(api.energyBalance.checkIn, device);
		expect(view).toMatchObject({ applied: false, currentTarget: null });
		expect(await alice.mutation(api.energyBalance.accept, card)).toEqual({
			effectiveFrom: "2027-01-04",
			target: estimate.proposedTarget,
		});
		expect(await alice.query(api.energyBalance.checkIn, device)).toMatchObject({
			applied: true,
			currentTarget: estimate.proposedTarget,
		});
	});

	it("Accept refuses a card left open past midnight", async () => {
		const t = convexTest(schema, modules);
		const alice = await seed(t, { days: 14, weighIns: 6 });
		const { estimate } = await alice.query(api.energyBalance.checkIn, {
			today,
			utcOffsetMinutes: offset,
		});
		if (estimate.status !== "ready") throw new Error("expected a proposal");
		// Monday: Friday's card would otherwise write a goal for today.
		vi.setSystemTime(noon("2027-01-04"));
		await expect(
			alice.mutation(api.energyBalance.accept, {
				today,
				utcOffsetMinutes: offset,
				proposedTarget: estimate.proposedTarget,
			}),
		).rejects.toMatchObject({ data: { code: "operationConflict" } });
	});

	it("Accept and the goal rate require authentication", async () => {
		const t = convexTest(schema, modules);
		await expect(
			t.mutation(api.energyBalance.accept, {
				today,
				utcOffsetMinutes: offset,
				proposedTarget: 2400,
			}),
		).rejects.toMatchObject({ data: { code: "unauthenticated" } });
		await expect(
			t.mutation(api.energyBalance.setGoalRate, { goalRate: 0 }),
		).rejects.toMatchObject({ data: { code: "unauthenticated" } });
	});

	it("Accept refuses without enough data, and a goal rate must be offered", async () => {
		const t = convexTest(schema, modules);
		const alice = await seed(t, { days: 3, weighIns: 1 });
		await expect(
			alice.mutation(api.energyBalance.accept, {
				today,
				utcOffsetMinutes: offset,
				proposedTarget: 2400,
			}),
		).rejects.toMatchObject({ data: { code: "invalid" } });
		await expect(
			alice.mutation(api.energyBalance.setGoalRate, { goalRate: -3 }),
		).rejects.toMatchObject({ data: { code: "invalid" } });
	});

	it("past the metric cap drops the cut day whole, never only its hand-logged weight", async () => {
		const t = convexTest(schema, modules);
		const alice = await seed(t, { days: 14, weighIns: 6 });
		const baseline = await alice.query(api.energyBalance.checkIn, {
			today,
			utcOffsetMinutes: offset,
		});
		expect(baseline.estimate).toMatchObject({
			status: "ready",
			proposedTarget: 2400,
		});
		// The oldest weigh-in day also has a later Apple Health weight; then
		// enough body-fat rows that the cap falls between the two.
		const oldest = shiftIsoDate(today, -12);
		await t.run(async (ctx) => {
			await ctx.db.insert("bodyMetrics", {
				userId: "alice",
				date: noon(oldest) + 3_600_000,
				weight: 81,
				unit: "kg",
				source: "appleHealth",
			});
			for (let index = 0; index < 1994; index++)
				await ctx.db.insert("bodyMetrics", {
					userId: "alice",
					date: noon(shiftIsoDate(today, -1)) + index,
					bodyFatPct: 20,
					unit: "kg",
				});
		});
		const capped = await alice.query(api.energyBalance.checkIn, {
			today,
			utcOffsetMinutes: offset,
		});
		expect(capped.estimate).toMatchObject({
			status: "ready",
			weighInDays: 5,
			proposedTarget: 2400,
		});
	});

	it("knows when today's weigh-in is logged", async () => {
		const t = convexTest(schema, modules);
		const alice = t.withIdentity({ subject: "alice" });
		await alice.mutation(api.bodyMetrics.add, {
			date: noon(today),
			weight: 80,
			unit: "kg",
		});
		expect(
			await alice.query(api.energyBalance.checkIn, {
				today,
				utcOffsetMinutes: offset,
			}),
		).toMatchObject({ weighedInToday: true, todayWeight: 80 });
	});

	it("confirms today's latest hand-logged weight, not an average (APP-2241)", async () => {
		const t = convexTest(schema, modules);
		const alice = t.withIdentity({ subject: "alice" });
		await alice.mutation(api.bodyMetrics.add, {
			date: noon(today) - 60_000,
			weight: 80,
			unit: "kg",
		});
		await alice.mutation(api.bodyMetrics.add, {
			date: noon(today),
			weight: 82,
			unit: "kg",
		});
		expect(
			await alice.query(api.energyBalance.checkIn, {
				today,
				utcOffsetMinutes: offset,
			}),
		).toMatchObject({ weighedInToday: true, todayWeight: 82 });
	});

	it("projects no gain tomorrow when the oldest weight leaves the window (APP-2241)", async () => {
		const t = convexTest(schema, modules);
		const alice = t.withIdentity({ subject: "alice" });
		for (const date of [
			shiftIsoDate(today, -21),
			shiftIsoDate(today, -4),
			shiftIsoDate(today, -3),
			today,
		])
			await alice.mutation(api.bodyMetrics.add, {
				date: noon(date),
				weight: 80,
				unit: "kg",
			});
		expect(
			await alice.query(api.energyBalance.checkIn, {
				today,
				utcOffsetMinutes: offset,
			}),
		).toMatchObject({
			estimate: { weighInDays: 3 },
			weighInDaysTomorrow: 3,
		});
	});

	it("counts today's weigh-in from the next local day (APP-2241)", async () => {
		const t = convexTest(schema, modules);
		const alice = t.withIdentity({ subject: "alice" });
		// 23:30 local: the last half hour of `today`.
		await alice.mutation(api.bodyMetrics.add, {
			date: Date.parse(`${today}T23:30:00Z`) - offset * 60_000,
			weight: 82.4,
			unit: "kg",
		});
		const before = await alice.query(api.energyBalance.checkIn, {
			today,
			utcOffsetMinutes: offset,
		});
		expect(before).toMatchObject({
			estimate: {
				status: "notEnoughData",
				to: shiftIsoDate(today, -1),
				weighInDays: 0,
				missing: { completeDays: 10, weighIns: 4 },
			},
			weighedInToday: true,
			todayWeight: 82.4,
			weighInDaysTomorrow: 1,
		});
		// Just after local midnight the phone asks for the next day.
		vi.setSystemTime(Date.parse(`${today}T23:05:00Z`));
		const tomorrow = shiftIsoDate(today, 1);
		const after = await alice.query(api.energyBalance.checkIn, {
			today: tomorrow,
			utcOffsetMinutes: offset,
		});
		expect(after).toMatchObject({
			estimate: {
				status: "notEnoughData",
				from: shiftIsoDate(tomorrow, -21),
				to: today,
				weighInDays: 1,
				missing: { completeDays: 10, weighIns: 3 },
			},
			weighedInToday: false,
			todayWeight: null,
			weighInDaysTomorrow: 1,
		});
	});
});
