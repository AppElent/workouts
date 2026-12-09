/// <reference types="vite/client" />

import { calculateOneRepMax } from "@foundry/core";
import { SHIPPED_EXERCISES } from "@foundry/core/exercises";
import { convexTest } from "convex-test";
import { expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

it("keeps latest-set and best-estimate answers correct as history grows", async () => {
	const t = convexTest(schema, modules);
	const alice = t.withIdentity({ subject: "alice" });
	const exerciseId = SHIPPED_EXERCISES[0]._id;
	const sessionId = await t.run((ctx) =>
		ctx.db.insert("workoutSessions", {
			userId: "alice",
			status: "active",
			startTime: 1,
			date: 1,
		}),
	);
	const fields = {
		sessionId,
		exerciseId,
		setNumber: 1,
		reps: 5,
		weight: 60,
		unit: "kg" as const,
		setType: "working" as const,
	};
	const add = (weight: number) =>
		alice.mutation(api.sets.add, {
			...fields,
			weight,
			operationId: crypto.randomUUID(),
		});
	for (let i = 0; i < 10; i++) await add(60 + i);
	const best = await add(150);
	const latest = await add(80);
	expect(
		(await alice.query(api.sets.getLastForExercise, { exerciseId }))?._id,
	).toBe(latest);
	expect(
		await t
			.withIdentity({ subject: "bob" })
			.query(api.sets.getLastForExercise, { exerciseId }),
	).toBeNull();
	await alice.mutation(api.sets.update, { id: best, weight: 20 });
	const estimates = await alice.query(api.oneRepMaxes.listCurrentForUser, {});
	expect(estimates[0].value).toBe(calculateOneRepMax(80, 5).value);
	await alice.mutation(api.sets.remove, { id: latest });
	expect(
		(await alice.query(api.oneRepMaxes.listCurrentForUser, {}))[0].value,
	).toBe(calculateOneRepMax(69, 5).value);
});

it("orders historical performance by logged time and excludes only the requested current session", async () => {
	const t = convexTest(schema, modules);
	const exerciseId = SHIPPED_EXERCISES[0]._id;
	const seeded = await t.run(async (ctx) => {
		const older = await ctx.db.insert("workoutSessions", {
			userId: "alice",
			status: "completed",
			startTime: 1,
			date: 1,
		});
		const previous = await ctx.db.insert("workoutSessions", {
			userId: "alice",
			status: "completed",
			startTime: 2,
			date: 2,
		});
		const current = await ctx.db.insert("workoutSessions", {
			userId: "alice",
			status: "active",
			startTime: 3,
			date: 3,
		});
		const values = {
			userId: "alice",
			exerciseId,
			setNumber: 1,
			reps: 5,
			weight: 60,
			unit: "kg" as const,
			setType: "working" as const,
		};
		const previousSet = await ctx.db.insert("sets", {
			...values,
			sessionId: previous,
			loggedAt: 20,
		});
		const currentSet = await ctx.db.insert("sets", {
			...values,
			sessionId: current,
			loggedAt: 30,
		});
		// Imported older history may have a later creation time.
		await ctx.db.insert("sets", { ...values, sessionId: older, loggedAt: 10 });
		await ctx.db.insert("sets", {
			...values,
			userId: "bob",
			sessionId: older,
			loggedAt: 40,
		});
		return { current, currentSet, previousSet };
	});
	const alice = t.withIdentity({ subject: "alice" });
	expect(
		(await alice.query(api.sets.getLastForExercise, { exerciseId }))?._id,
	).toBe(seeded.currentSet);
	expect(
		(
			await alice.query(api.sets.getLastForExercise, {
				exerciseId,
				excludeSessionId: seeded.current,
			})
		)?._id,
	).toBe(seeded.previousSet);
});

async function noteSetup() {
	const t = convexTest(schema, modules);
	const alice = t.withIdentity({ subject: "alice" });
	const sessionId = await t.run((ctx) =>
		ctx.db.insert("workoutSessions", {
			userId: "alice",
			status: "active",
			startTime: 1,
			date: 1,
		}),
	);
	const add = (notes?: string, operationId: string = crypto.randomUUID()) =>
		alice.mutation(api.sets.add, {
			sessionId,
			exerciseId: SHIPPED_EXERCISES[0]._id,
			setNumber: 1,
			reps: 5,
			weight: 60,
			unit: "kg",
			setType: "working",
			operationId,
			...(notes === undefined ? {} : { notes }),
		});
	const read = (id: Awaited<ReturnType<typeof add>>) =>
		t.run((ctx) => ctx.db.get(id));
	return { alice, add, read };
}

it("saves a set's note trimmed, and none when it is empty", async () => {
	const { add, read } = await noteSetup();
	expect((await read(await add("  narrow grip\n")))?.notes).toBe("narrow grip");
	expect(await read(await add("  "))).not.toHaveProperty("notes");
	expect(await read(await add())).not.toHaveProperty("notes");
});

it("matches a retried log whether an empty note is sent or left out", async () => {
	const { add } = await noteSetup();
	const id = await add(undefined, "note-retry");
	expect(await add(" ", "note-retry")).toBe(id);
});

it("keeps a set's note when an update leaves it out, replaces it, and clears it", async () => {
	const { alice, add, read } = await noteSetup();
	const id = await add("narrow grip");
	await alice.mutation(api.sets.update, { id, reps: 6, rpe: null });
	expect(await read(id)).toMatchObject({ reps: 6, notes: "narrow grip" });
	await alice.mutation(api.sets.update, { id, notes: " paused " });
	expect(await read(id)).toMatchObject({ reps: 6, notes: "paused" });
	await alice.mutation(api.sets.update, { id, notes: "" });
	expect(await read(id)).not.toHaveProperty("notes");
});

it("refuses a note over 500 characters on log and update", async () => {
	const { alice, add, read } = await noteSetup();
	const full = "a".repeat(500);
	const id = await add(` ${full} `);
	expect((await read(id))?.notes).toBe(full);
	await expect(add(`${full}a`)).rejects.toThrow("tooLong");
	await expect(
		alice.mutation(api.sets.update, { id, notes: `${full}a` }),
	).rejects.toThrow("tooLong");
	expect((await read(id))?.notes).toBe(full);
});

it("returns sets and log results in their stored shape, with and without optional fields", async () => {
	const t = convexTest(schema, modules);
	const alice = t.withIdentity({ subject: "alice" });
	const exerciseId = SHIPPED_EXERCISES[0]._id;
	const sessionId = await alice.mutation(api.workoutSessions.create, {});
	const base = {
		sessionId,
		exerciseId,
		setNumber: 1,
		reps: 5,
		weight: 60,
		unit: "kg" as const,
		setType: "working" as const,
	};
	const full = { rpe: 8.5, notes: "Paused" };
	const id = await alice.mutation(api.sets.add, {
		...base,
		...full,
		operationId: "full",
	});
	// A set from before references and verification were stored.
	const legacyId = await t.run((ctx) =>
		ctx.db.insert("sets", {
			...base,
			userId: "alice",
			setNumber: 2,
			loggedAt: 1,
		}),
	);
	const sets = await alice.query(api.sets.listForSession, { sessionId });
	expect(sets).toEqual([
		{
			...base,
			...full,
			_id: id,
			_creationTime: expect.any(Number),
			userId: "alice",
			loggedAt: expect.any(Number),
			performanceVerified: true,
			referenceKind: "calculated",
			referenceValueKg: expect.any(Number),
		},
		{
			...base,
			_id: legacyId,
			_creationTime: expect.any(Number),
			userId: "alice",
			setNumber: 2,
			loggedAt: 1,
		},
	]);
	expect(
		await alice.query(api.sets.getLastForExercise, { exerciseId }),
	).toEqual(sets[0]);

	const result = (operationId: string) =>
		alice.query(api.sets.getLogResult, { operationId });
	expect(await result("unknown")).toBeNull();
	expect(await result("full")).toEqual({ setId: id, status: "saved" });
	expect(await alice.mutation(api.sets.update, { id, reps: 6 })).toBeNull();
	expect(await alice.mutation(api.sets.remove, { id })).toBeNull();
	expect(await result("full")).toEqual({ setId: id, status: "removed" });

	for (const call of [
		() => t.query(api.sets.listForSession, { sessionId }),
		() => t.query(api.sets.getLastForExercise, { exerciseId }),
		() => t.query(api.sets.getLogResult, { operationId: "full" }),
		() => t.mutation(api.sets.add, { ...base, operationId: "signed-out" }),
		() => t.mutation(api.sets.update, { id: legacyId, reps: 6 }),
		() => t.mutation(api.sets.remove, { id: legacyId }),
	])
		await expect(call()).rejects.toMatchObject({
			data: { code: "unauthenticated" },
		});
});
