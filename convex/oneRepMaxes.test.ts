/// <reference types="vite/client" />

import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");
const exerciseId = "shipped:exercise:barbell-bench-press";

describe("one-rep maxes", () => {
	it("needs a signed-in caller", async () => {
		const t = convexTest(schema, modules);
		await expect(
			t.query(api.oneRepMaxes.getCurrentForExercise, { exerciseId }),
		).rejects.toMatchObject({ data: { code: "unauthenticated" } });
		await expect(
			t.query(api.oneRepMaxes.listCurrentForUser, {}),
		).rejects.toMatchObject({ data: { code: "unauthenticated" } });
		await expect(
			t.query(api.oneRepMaxes.listForExercise, { exerciseId }),
		).rejects.toMatchObject({ data: { code: "unauthenticated" } });
		await expect(
			t.mutation(api.oneRepMaxes.addManual, {
				exerciseId,
				value: 100,
				unit: "kg",
			}),
		).rejects.toMatchObject({ data: { code: "unauthenticated" } });
	});

	it("returns manual and set-derived records in their stored shape", async () => {
		const t = convexTest(schema, modules);
		const athlete = t.withIdentity({ subject: "alice" });
		expect(
			await athlete.query(api.oneRepMaxes.getCurrentForExercise, {
				exerciseId,
			}),
		).toBeNull();
		expect(await athlete.query(api.oneRepMaxes.listCurrentForUser, {})).toEqual(
			[],
		);
		const derived = await t.run(async (ctx) => {
			const sessionId = await ctx.db.insert("workoutSessions", {
				userId: "alice",
				date: 1,
				startTime: 1,
				status: "completed",
			});
			const sourceSetId = await ctx.db.insert("sets", {
				userId: "alice",
				sessionId,
				exerciseId,
				setNumber: 1,
				reps: 5,
				weight: 90,
				unit: "kg",
				setType: "working",
				loggedAt: 1,
			});
			return ctx.db.insert("oneRepMaxes", {
				userId: "alice",
				exerciseId,
				value: 101,
				unit: "kg",
				date: 1,
				source: "calculated",
				formula: "epley",
				sourceSetId,
			});
		});
		const manual = await athlete.mutation(api.oneRepMaxes.addManual, {
			exerciseId,
			value: 110,
			unit: "kg",
			date: 2,
		});
		const history = await athlete.query(api.oneRepMaxes.listForExercise, {
			exerciseId,
		});
		expect(history.map((record) => record._id)).toEqual([derived, manual]);
		expect(history[0]).toMatchObject({
			formula: "epley",
			source: "calculated",
		});
		expect(history[1]).toEqual({
			_id: manual,
			_creationTime: expect.any(Number),
			userId: "alice",
			exerciseId,
			value: 110,
			unit: "kg",
			date: 2,
			source: "manual",
		});
		const current = await athlete.query(api.oneRepMaxes.getCurrentForExercise, {
			exerciseId,
		});
		expect(current).not.toBeNull();
		expect(await athlete.query(api.oneRepMaxes.listCurrentForUser, {})).toEqual(
			[current],
		);
	});
});
