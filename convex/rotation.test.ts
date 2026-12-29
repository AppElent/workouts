/// <reference types="vite/client" />

import { SHIPPED_EXERCISES } from "@foundry/core/exercises";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { deletePersonalData, exportTables } from "./lib/personalData";
import { acceptsSuggestion, MAX_ROTATION_LENGTH } from "./lib/rotation";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");
const bench = SHIPPED_EXERCISES[0]._id;

function setup() {
	const t = convexTest(schema, modules);
	return {
		t,
		alice: t.withIdentity({ subject: "alice" }),
		bob: t.withIdentity({ subject: "bob" }),
	};
}
type Athlete = ReturnType<typeof setup>["alice"];

const routine = (athlete: Athlete, name: string, weight = 60) =>
	athlete.mutation(api.routines.create, {
		name,
		exercises: [
			{
				exerciseId: bench,
				defaultSets: 3,
				defaultReps: 8,
				defaultWeight: weight,
			},
		],
	});

/** Starts a session (from a routine or empty), logs one set and finishes it. */
async function train(athlete: Athlete, routineId?: Id<"routines">) {
	const sessionId = routineId
		? await athlete.mutation(api.routines.startSession, { routineId })
		: await athlete.mutation(api.workoutSessions.create, {});
	await athlete.mutation(api.sets.add, {
		operationId: crypto.randomUUID(),
		sessionId,
		exerciseId: bench,
		setNumber: 1,
		reps: 8,
		weight: 60,
		unit: "kg",
		setType: "working",
	});
	await athlete.mutation(api.workoutSessions.finish, { id: sessionId });
	return sessionId;
}

const nextIndex = async (athlete: Athlete) =>
	(await athlete.query(api.rotation.get, {}))?.nextIndex;

async function threeDay(athlete: Athlete) {
	const ids = [
		await routine(athlete, "Push"),
		await routine(athlete, "Pull"),
		await routine(athlete, "Legs"),
	];
	await athlete.mutation(api.rotation.save, {
		routineIds: ids,
		nextIndex: 0,
		base: null,
	});
	return ids;
}

describe("rotation", () => {
	it("refuses a caller who is not signed in", async () => {
		const { t } = setup();
		await expect(t.query(api.rotation.get, {})).rejects.toMatchObject({
			data: { code: "unauthenticated" },
		});
		await expect(
			t.mutation(api.rotation.save, {
				routineIds: [],
				nextIndex: 0,
				base: null,
			}),
		).rejects.toMatchObject({ data: { code: "unauthenticated" } });
		await expect(
			t.mutation(api.rotation.skip, { fromIndex: 0 }),
		).rejects.toMatchObject({ data: { code: "unauthenticated" } });
	});

	it("is null without a rotation, and finishing changes nothing", async () => {
		const { alice } = setup();
		const push = await routine(alice, "Push");
		await train(alice, push);
		expect(await alice.query(api.rotation.get, {})).toBeNull();
	});

	it("shows the next routine with its planned top set before any history", async () => {
		const { alice } = setup();
		const [push] = await threeDay(alice);
		expect(await alice.query(api.rotation.get, {})).toMatchObject({
			nextIndex: 0,
			next: {
				routineId: push,
				name: "Push",
				topSet: {
					exerciseName: SHIPPED_EXERCISES[0].name,
					weight: 60,
					reps: 8,
					unit: "kg",
					suggested: false,
				},
			},
		});
	});

	it("shows the next-load suggestion as the top set once there is history", async () => {
		const { alice } = setup();
		const [push] = await threeDay(alice);
		await train(alice, push);
		await alice.mutation(api.rotation.skip, { fromIndex: 1 });
		await alice.mutation(api.rotation.skip, { fromIndex: 2 });
		const next = (await alice.query(api.rotation.get, {}))?.next;
		expect(next?.routineId).toBe(push);
		expect(next?.topSet).toMatchObject({ reps: 8, suggested: true });
		expect(next?.topSet?.weight).toBeGreaterThan(60);
	});

	it("suggests a top set only from positions the routine plans", async () => {
		const { alice } = setup();
		const single = await alice.mutation(api.routines.create, {
			name: "Single",
			exercises: [
				{
					exerciseId: bench,
					defaultSets: 1,
					defaultReps: 8,
					defaultWeight: 60,
				},
			],
		});
		await alice.mutation(api.rotation.save, {
			routineIds: [single],
			nextIndex: 0,
			base: null,
		});
		const sessionId = await alice.mutation(api.routines.startSession, {
			routineId: single,
		});
		for (const [setNumber, weight] of [
			[1, 60],
			[2, 70],
			[3, 80],
		])
			await alice.mutation(api.sets.add, {
				operationId: crypto.randomUUID(),
				sessionId,
				exerciseId: bench,
				setNumber,
				reps: 8,
				weight,
				unit: "kg",
				setType: "working",
			});
		await alice.mutation(api.workoutSessions.finish, { id: sessionId });
		const top = (await alice.query(api.rotation.get, {}))?.next?.topSet;
		expect(top?.suggested).toBe(true);
		expect(top?.weight).toBeLessThan(70);
	});

	it.each([
		[{ weight: 60, reps: 8 }, true, true],
		[{ weight: 0, reps: 8 }, true, false],
		[{ weight: 0, reps: 8 }, false, true],
		[{ weight: 60, reps: 0 }, true, false],
		[{ weight: 0, reps: 1005 }, false, false],
		[{ weight: 2500, reps: 5 }, true, false],
		[{ weight: Number.NaN, reps: 5 }, true, false],
	])(
		"takes a suggestion %o (loaded %s) as the top set: %s",
		(set, loaded, ok) => {
			expect(acceptsSuggestion(set, loaded)).toBe(ok);
		},
	);

	it("refuses a save from a stale editor, and never recreates a cleared rotation", async () => {
		const { alice } = setup();
		const [push, pull, legs] = await threeDay(alice);
		const opened = { routineIds: [push, pull, legs], nextIndex: 0 };
		await train(alice, push);
		await expect(
			alice.mutation(api.rotation.save, {
				routineIds: [push, pull, legs],
				nextIndex: 0,
				base: opened,
			}),
		).rejects.toMatchObject({ data: { code: "operationConflict" } });
		expect(await nextIndex(alice)).toBe(1);
		await expect(
			alice.mutation(api.rotation.save, {
				routineIds: [push],
				nextIndex: 0,
				base: null,
			}),
		).rejects.toMatchObject({ data: { code: "operationConflict" } });
		await alice.mutation(api.rotation.save, {
			routineIds: [],
			nextIndex: 0,
			base: { ...opened, nextIndex: 1 },
		});
		await expect(
			alice.mutation(api.rotation.save, {
				routineIds: [push],
				nextIndex: 0,
				base: { ...opened, nextIndex: 1 },
			}),
		).rejects.toMatchObject({ data: { code: "recordDeleted" } });
		expect(await alice.query(api.rotation.get, {})).toBeNull();
	});

	it("advances when the next routine finishes, on any client, and wraps", async () => {
		const { alice } = setup();
		const [push, pull, legs] = await threeDay(alice);
		await train(alice, push);
		expect(await nextIndex(alice)).toBe(1);
		await train(alice, pull);
		await train(alice, legs);
		expect(await nextIndex(alice)).toBe(0);
	});

	it("does not advance for another routine, no routine, a cancel or a second finish", async () => {
		const { alice } = setup();
		const [push, pull] = await threeDay(alice);
		await train(alice, pull);
		await train(alice);
		const cancelled = await alice.mutation(api.routines.startSession, {
			routineId: push,
		});
		await alice.mutation(api.workoutSessions.cancel, { id: cancelled });
		expect(await nextIndex(alice)).toBe(0);
		const done = await train(alice, push);
		await alice.mutation(api.workoutSessions.finish, { id: done });
		expect(await nextIndex(alice)).toBe(1);
	});

	it("skips once per shown position and wraps", async () => {
		const { alice } = setup();
		await threeDay(alice);
		expect(await alice.mutation(api.rotation.skip, { fromIndex: 0 })).toBe(1);
		// A double tap sends the same position again.
		expect(await alice.mutation(api.rotation.skip, { fromIndex: 0 })).toBe(1);
		await alice.mutation(api.rotation.skip, { fromIndex: 1 });
		expect(await alice.mutation(api.rotation.skip, { fromIndex: 2 })).toBe(0);
	});

	it("skips nothing when the shown routine was deleted elsewhere", async () => {
		const { alice } = setup();
		const [push, pull, legs] = await threeDay(alice);
		// The phone still shows Push at position 0; another device deletes it,
		// so Pull is now next at that same position.
		await alice.mutation(api.routines.remove, { id: push });
		expect(
			await alice.mutation(api.rotation.skip, {
				fromIndex: 0,
				routineId: push,
			}),
		).toBe(0);
		expect((await alice.query(api.rotation.get, {}))?.next?.routineId).toBe(
			pull,
		);
		// The matching routine skips as before.
		expect(
			await alice.mutation(api.rotation.skip, {
				fromIndex: 0,
				routineId: pull,
			}),
		).toBe(1);
		expect((await alice.query(api.rotation.get, {}))?.next?.routineId).toBe(
			legs,
		);
	});

	it("refuses to skip without a rotation", async () => {
		const { alice } = setup();
		await expect(
			alice.mutation(api.rotation.skip, { fromIndex: 0 }),
		).rejects.toMatchObject({ data: { code: "notFound" } });
	});

	it("allows repeats, and clears with an empty list", async () => {
		const { alice } = setup();
		const a = await routine(alice, "A");
		const b = await routine(alice, "B");
		await alice.mutation(api.rotation.save, {
			routineIds: [a, b, a],
			nextIndex: 2,
			base: null,
		});
		await train(alice, a);
		expect(await nextIndex(alice)).toBe(0);
		await alice.mutation(api.rotation.save, {
			routineIds: [],
			nextIndex: 0,
			base: { routineIds: [a, b, a], nextIndex: 0 },
		});
		expect(await alice.query(api.rotation.get, {})).toBeNull();
	});

	it("refuses another account's routine, a bad index and too many entries", async () => {
		const { alice, bob } = setup();
		const mine = await routine(alice, "Mine");
		const theirs = await routine(bob, "Theirs");
		await expect(
			alice.mutation(api.rotation.save, {
				routineIds: [mine, theirs],
				nextIndex: 0,
				base: null,
			}),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		for (const index of [-1, 1, 0.5])
			await expect(
				alice.mutation(api.rotation.save, {
					routineIds: [mine],
					nextIndex: index,
					base: null,
				}),
			).rejects.toMatchObject({ data: { code: "invalid" } });
		await expect(
			alice.mutation(api.rotation.save, {
				routineIds: Array(MAX_ROTATION_LENGTH + 1).fill(mine),
				nextIndex: 0,
				base: null,
			}),
		).rejects.toMatchObject({ data: { code: "tooLarge" } });
		expect(await bob.query(api.rotation.get, {})).toBeNull();
	});

	it("prunes a deleted routine and keeps the next one", async () => {
		const { alice } = setup();
		const a = await routine(alice, "A");
		const b = await routine(alice, "B");
		const c = await routine(alice, "C");
		await alice.mutation(api.rotation.save, {
			routineIds: [a, b, a, c],
			nextIndex: 3,
			base: null,
		});
		await alice.mutation(api.routines.remove, { id: a });
		expect(await alice.query(api.rotation.get, {})).toMatchObject({
			routineIds: [b, c],
			nextIndex: 1,
			next: { routineId: c },
		});
	});

	it("moves to the following routine when the next one is deleted, wrapping", async () => {
		const { alice } = setup();
		const a = await routine(alice, "A");
		const b = await routine(alice, "B");
		const c = await routine(alice, "C");
		await alice.mutation(api.rotation.save, {
			routineIds: [a, b, c],
			nextIndex: 1,
			base: null,
		});
		await alice.mutation(api.routines.remove, { id: b });
		expect(await alice.query(api.rotation.get, {})).toMatchObject({
			routineIds: [a, c],
			next: { routineId: c },
		});
		await alice.mutation(api.routines.remove, { id: c });
		expect(await alice.query(api.rotation.get, {})).toMatchObject({
			routineIds: [a],
			nextIndex: 0,
		});
		await alice.mutation(api.routines.remove, { id: a });
		expect(await alice.query(api.rotation.get, {})).toBeNull();
	});

	it("is exported and deleted with the account", async () => {
		const { t, alice } = setup();
		await threeDay(alice);
		expect(exportTables).toContain("trainingRotations");
		await t.run(async (ctx) => {
			await deletePersonalData(ctx, "alice", {
				budget: 1000,
				keepPreferences: false,
			});
		});
		expect(
			await t.run((ctx) => ctx.db.query("trainingRotations").collect()),
		).toEqual([]);
	});
});
