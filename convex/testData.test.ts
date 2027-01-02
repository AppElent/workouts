/// <reference types="vite/client" />
import { SHIPPED_EXERCISES } from "@foundry/core/exercises";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import {
	isTestDataEmail,
	parseTestDataEmails,
	testDataAllowed,
} from "./lib/auth";
import { readStrengthReferences } from "./lib/strengthReferences";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");
const TODAY = "2026-10-10";
const routineExercises = [
	{ exerciseId: SHIPPED_EXERCISES[0]._id, defaultSets: 3, defaultReps: 8 },
];
const nutrients = {
	energy: { kind: "value", amount: 100 },
	protein: { kind: "value", amount: 5 },
	carbs: { kind: "value", amount: 10 },
	fat: { kind: "value", amount: 2 },
	saturatedFat: { kind: "value", amount: 0 },
	fibre: { kind: "absent" },
	sugars: { kind: "trace" },
	salt: { kind: "value", amount: 0.1 },
} as const;

function account(
	t: ReturnType<typeof convexTest>,
	subject: string,
	email = `${subject}@example.com`,
	emailVerified = true,
) {
	return t.withIdentity({ subject, email, emailVerified });
}

type Caller = ReturnType<typeof account>;

function present<T>(value: T | null | undefined): T {
	if (value == null) throw new Error("expected a value");
	return value;
}

const load = (caller: Caller, subject: string) =>
	caller.mutation(api.testData.load, {
		expectedSubject: subject,
		today: TODAY,
	});
const clear = (caller: Caller, subject: string) =>
	caller.mutation(api.testData.clear, { expectedSubject: subject });

/** Real records of every kind Load also writes, some on test dates. */
async function addRealData(caller: Caller, subject: string) {
	await caller.mutation(api.routines.create, {
		name: "Real routine",
		exercises: routineExercises,
	});
	await caller.mutation(api.bodyMetrics.add, {
		date: Date.parse("2026-09-01T08:00:00Z"),
		weight: 80,
		unit: "kg",
	});
	await caller.mutation(api.nutritionDiary.applyOperation, {
		operationId: "real-snack",
		expectedSubject: subject,
		operation: {
			kind: "create",
			entry: {
				clientEntryId: "real-snack",
				date: TODAY,
				meal: "snacks",
				name: { en: "Real snack", nl: "Echte snack" },
				serving: { en: "Serving", nl: "Portie" },
				quantity: 1,
				amount: 100,
				baseUnit: "g",
				nutrients,
				provenance: { source: "oneOff" },
			},
		},
	});
	await caller.mutation(api.nutritionGoals.replace, {
		effectiveFrom: "2026-09-01",
		goals: [{ nutrient: "energy", direction: "max", target: 2500 }],
	});
	await caller.mutation(api.nutritionDrafts.save, {
		operationId: "real-draft",
		expectedSubject: subject,
		id: "real-draft",
		action: "create",
		input: { date: TODAY, meal: "dinner", note: "Real dinner" },
	});
}

async function realDataOf(caller: Caller) {
	return {
		routines: (await caller.query(api.routines.list, {})).map((r) => r.name),
		weights: (await caller.query(api.bodyMetrics.list, {})).map(
			(m) => m.weight,
		),
		diary: (
			await caller.query(api.nutritionDiary.day, { date: TODAY })
		).entries.map((e) => e.name.en),
		goals: (await caller.query(api.nutritionGoals.forDate, { date: TODAY }))
			.goals,
		drafts: (
			await caller.query(api.nutritionDrafts.list, {
				startDate: "2026-09-01",
				endDate: TODAY,
				paginationOpts: { cursor: null, numItems: 50 },
			})
		).page.map((d) => d.note),
		draftCount: (
			await caller.query(api.nutritionDrafts.summary, { date: "2026-10-11" })
		).count,
	};
}

beforeEach(() => {
	vi.stubEnv("TEST_DATA_EMAILS", " test@test.com, Owner@Example.com ,");
});

afterEach(() => {
	vi.unstubAllEnvs();
	vi.useRealTimers();
});

describe("the TEST_DATA_EMAILS gate", () => {
	it("parses a trimmed, case-insensitive list and drops blanks", () => {
		expect(parseTestDataEmails(" A@x.com ,, b@y.com ,")).toEqual([
			"a@x.com",
			"b@y.com",
		]);
		expect(parseTestDataEmails(undefined)).toEqual([]);
		expect(parseTestDataEmails(",")).toEqual([]);
	});

	it.each([
		["a listed email", "test@test.com", true],
		["a case difference", "TEST@Test.com", true],
		["extra whitespace", "  test@test.com ", true],
		["another email", "other@test.com", false],
		["no email", undefined, false],
		["a blank email", " ", false],
	])("matches %s", (_, email, allowed) => {
		expect(isTestDataEmail(email, "x@y.com, test@test.com")).toBe(allowed);
	});

	it.each([
		["unset", undefined],
		["empty", ""],
		["comma-only (revoked)", ","],
	])("is off when the list is %s", async (_, list) => {
		vi.stubEnv("TEST_DATA_EMAILS", list);
		const identity = { email: "test@test.com", emailVerified: true };
		const ctx = { auth: { getUserIdentity: async () => identity } };
		expect(await testDataAllowed(ctx as never)).toBe(false);
	});

	it.each([
		["missing", undefined],
		["false", false],
	])("is off when the verification claim is %s", async (_, verified) => {
		const identity = { email: "test@test.com", emailVerified: verified };
		const ctx = { auth: { getUserIdentity: async () => identity } };
		expect(await testDataAllowed(ctx as never, "test@test.com")).toBe(false);
	});

	it("shows the section only to a listed, verified, signed-in account", async () => {
		const t = convexTest(schema, modules);
		expect(await t.query(api.testData.availability, {})).toEqual({
			available: false,
		});
		for (const [caller, available] of [
			[account(t, "tester", "test@test.com"), true],
			[account(t, "owner", "owner@example.com"), true],
			[account(t, "other", "other@example.com"), false],
			[account(t, "unverified", "test@test.com", false), false],
		] as const)
			expect(await caller.query(api.testData.availability, {})).toEqual({
				available,
			});
		vi.stubEnv("TEST_DATA_EMAILS", ",");
		expect(
			await account(t, "tester", "test@test.com").query(
				api.testData.availability,
				{},
			),
		).toEqual({ available: false });
	});

	it("refuses Load and Clear to an unlisted account called directly", async () => {
		const t = convexTest(schema, modules);
		const other = account(t, "other");
		await addRealData(other, "other");
		const before = await realDataOf(other);
		await expect(load(other, "other")).rejects.toMatchObject({
			data: { code: "unavailable" },
		});
		await expect(clear(other, "other")).rejects.toMatchObject({
			data: { code: "unavailable" },
		});
		expect(await realDataOf(other)).toEqual(before);
		await expect(
			t.mutation(api.testData.clear, { expectedSubject: "tester" }),
		).rejects.toMatchObject({ data: { code: "unauthenticated" } });
		await expect(
			clear(account(t, "tester", "test@test.com"), "someone-else"),
		).rejects.toMatchObject({ data: { code: "accountChanged" } });
	});

	it("always refuses the old reset, whose builds then wipe the device", async () => {
		const t = convexTest(schema, modules);
		const tester = account(t, "tester", "test@test.com");
		for (const mode of ["load", "clear"] as const)
			await expect(
				tester.mutation(api.testData.reset, {
					mode,
					today: TODAY,
					expectedSubject: "tester",
				}),
			).rejects.toMatchObject({ data: { code: "unavailable" } });
	});
});

describe("Load and Clear", () => {
	it("load the baseline's edge cases and clear them completely", async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(new Date("2026-10-09T22:30:00Z"));
		const t = convexTest(schema, modules);
		const tester = account(t, "tester", "test@test.com");
		await load(tester, "tester");
		const history = await tester.query(api.activities.list, { limit: 100 });
		expect(new Set(history.items.map((item) => item.sport))).toEqual(
			new Set(["strength", "running", "cycling"]),
		);
		for (const table of ["bodyWeights", "bodyFatReadings"] as const)
			expect(await t.run((ctx) => ctx.db.query(table).collect())).toHaveLength(
				3,
			);
		const library = await tester.query(api.nutritionLibrary.browse, {
			query: "",
			paginationOpts: { cursor: null, numItems: 50 },
		});
		expect(library.page.some((record) => record.kind === "combo")).toBe(true);
		const routine = present(
			(await tester.query(api.routines.list, {})).find(
				(routine) => routine.name === "Test: Strength A",
			),
		);
		expect(
			await t.run((ctx) =>
				readStrengthReferences(ctx, "tester", routine.exercises[0].exerciseId),
			),
		).toMatchObject({
			measured: { source: "actual", value: 60 },
			estimated: { source: "calculated" },
			manual: { source: "manual", value: 75 },
		});
		const foods = library.page
			.filter((record) => record.kind === "food")
			.map((record) => JSON.parse(present(record.payload)));
		expect(
			foods.find((food) => food.id === "test-oats").nutrients.energy,
		).toEqual({ kind: "value", amount: 250 });
		expect(
			foods.find((food) => food.id === "test-fork").provenance.forkedFrom,
		).toBe("shipped:potatoes-raw");
		const today = await tester.query(api.nutritionDiary.day, { date: TODAY });
		expect(today.entries[0]).toMatchObject({
			isTestData: true,
			nutrients: { energy: { kind: "value", amount: 200 } },
		});
		expect(today.revision).toBeGreaterThan(0);
		const past = await tester.query(api.nutritionDiary.day, {
			date: "2026-10-08",
		});
		expect(past.entries.some((entry) => entry.estimated)).toBe(true);
		expect(
			past.entries.some(
				(entry) =>
					entry.provenance.source === "personal" &&
					entry.provenance.sourceId === "test-removed-food",
			),
		).toBe(true);
		expect(
			(await tester.query(api.nutritionGoals.forDate, { date: "2026-09-25" }))
				.goals,
		).toContainEqual({ nutrient: "protein", direction: "min", target: 100 });
		expect(
			(await tester.query(api.nutritionGoals.forDate, { date: TODAY })).goals,
		).toContainEqual({ nutrient: "protein", direction: "min", target: 130 });
		expect(
			(await tester.query(api.nutritionDrafts.summary, { date: "2026-10-11" }))
				.count,
		).toBe(1);

		expect(await clear(tester, "tester")).toEqual({
			libraryIds: expect.arrayContaining([
				"test-oats",
				"test-soup",
				"test-fork",
				"test-breakfast",
			]),
		});
		expect((await tester.query(api.activities.list, {})).items).toEqual([]);
		expect(await tester.query(api.routines.list, {})).toEqual([]);
		expect(await tester.query(api.bodyMetrics.list, {})).toEqual([]);
		for (const table of [
			"bodyWeights",
			"bodyFatReadings",
			"sets",
			"enduranceActivityDetails",
			"oneRepMaxes",
			"nutritionCaptureDraftCounts",
		] as const)
			expect(await t.run((ctx) => ctx.db.query(table).collect())).toEqual([]);
		expect(
			(
				await tester.query(api.nutritionLibrary.browse, {
					query: "",
					paginationOpts: { cursor: null, numItems: 50 },
				})
			).page,
		).toEqual([]);
		// Devices holding a test food read it back as removed.
		expect(
			await tester.query(api.nutritionLibrary.getMany, { ids: ["test-oats"] }),
		).toMatchObject([{ id: "test-oats", deleted: true, payload: null }]);
		const cleared = await tester.query(api.nutritionDiary.day, { date: TODAY });
		expect(cleared.entries).toEqual([]);
		expect(cleared.revision).toBeGreaterThan(today.revision);
		expect(
			(await tester.query(api.nutritionGoals.forDate, { date: TODAY })).goals,
		).toEqual([]);
	});

	it("add test data next to real data and leave the real data on Clear", async () => {
		const t = convexTest(schema, modules);
		const owner = account(t, "owner", "owner@example.com");
		await addRealData(owner, "owner");
		const real = await realDataOf(owner);
		await load(owner, "owner");
		const loaded = await realDataOf(owner);
		expect(loaded.routines).toEqual(
			expect.arrayContaining(["Real routine", "Test: Strength A"]),
		);
		expect(loaded.weights).toEqual(expect.arrayContaining([80, 75]));
		expect(loaded.diary).toEqual(
			expect.arrayContaining(["Real snack", "Test: Breakfast oats"]),
		);
		// Test goals never displace real ones.
		expect(loaded.goals).toEqual(real.goals);
		expect(loaded.drafts).toEqual(expect.arrayContaining(["Real dinner"]));
		expect(loaded.draftCount).toBe(real.draftCount + 1);
		await clear(owner, "owner");
		expect(await realDataOf(owner)).toEqual(real);
	});

	it("leave one set after loading twice, and clear only the caller's", async () => {
		const t = convexTest(schema, modules);
		const tester = account(t, "tester", "test@test.com");
		const owner = account(t, "owner", "owner@example.com");
		const snapshot = async (caller: Caller) => ({
			routines: (await caller.query(api.routines.list, {})).map((r) => r.name),
			sessions: (
				await caller.query(api.workoutSessions.listRecent, { limit: 100 })
			).length,
			library: (
				await caller.query(api.nutritionLibrary.browse, {
					query: "",
					paginationOpts: { cursor: null, numItems: 50 },
				})
			).page.map((r) => r.id),
			diary: (await caller.query(api.nutritionDiary.day, { date: TODAY }))
				.entries.length,
		});
		await load(owner, "owner");
		await load(tester, "tester");
		const first = await snapshot(tester);
		expect(first.sessions).toBeGreaterThan(0);
		await load(tester, "tester");
		expect(await snapshot(tester)).toEqual(first);
		// A Load after a Clear revives the tombstoned library records.
		await clear(tester, "tester");
		await load(tester, "tester");
		expect(await snapshot(tester)).toEqual(first);
		await clear(tester, "tester");
		expect(await snapshot(tester)).toEqual({
			routines: [],
			sessions: 0,
			library: [],
			diary: 0,
		});
		expect(await snapshot(owner)).toEqual(first);
	});

	it("keep an edited test food as test data", async () => {
		const t = convexTest(schema, modules);
		const tester = account(t, "tester", "test@test.com");
		await load(tester, "tester");
		const [oats] = await tester.query(api.nutritionLibrary.getMany, {
			ids: ["test-oats"],
		});
		const payload = JSON.parse(present(oats.payload));
		await tester.mutation(api.nutritionLibrary.save, {
			operationId: "edit-oats",
			expectedSubject: "tester",
			operation: {
				kind: "upsert",
				expectedRevision: oats.revision,
				record: {
					id: "test-oats",
					kind: "food",
					payload: JSON.stringify({
						...payload,
						updatedAt: payload.updatedAt + 1,
					}),
				},
			},
		});
		await clear(tester, "tester");
		expect(
			await tester.query(api.nutritionLibrary.getMany, { ids: ["test-oats"] }),
		).toMatchObject([{ deleted: true }]);
	});

	it("keep a test exercise that real sets use, and rebuild references from real sets", async () => {
		const t = convexTest(schema, modules);
		const tester = account(t, "tester", "test@test.com");
		await load(tester, "tester");
		const personalPage = () =>
			tester.query(api.exercises.listPersonal, {
				paginationOpts: { cursor: null, numItems: 50 },
			});
		const personal = present(
			(await personalPage()).page.find(
				(exercise) => exercise.name === "Test: Paused press",
			),
		);
		const barbell = present(
			SHIPPED_EXERCISES.find((item) => item.equipment === "barbell"),
		);
		const sessionId = await tester.mutation(api.workoutSessions.create, {});
		for (const [index, exerciseId] of [personal._id, barbell._id].entries())
			await tester.mutation(api.sets.add, {
				operationId: `real-set-${index}`,
				sessionId,
				exerciseId,
				setNumber: 1,
				setType: "working",
				reps: 3,
				weight: 40,
				unit: "kg",
			});
		await clear(tester, "tester");
		expect((await personalPage()).page.map((e) => e.name)).toEqual([
			"Test: Paused press",
		]);
		expect(
			await tester.query(api.sets.listForSession, { sessionId }),
		).toHaveLength(2);
		const references = await t.run((ctx) =>
			readStrengthReferences(ctx, "tester", barbell._id),
		);
		// Only the real 3 × 40 kg set is left to estimate from.
		expect(references).toMatchObject({
			manual: null,
			measured: null,
			estimated: { source: "calculated" },
		});
		expect(references.estimated?.value).toBeLessThan(50);
	});
});
