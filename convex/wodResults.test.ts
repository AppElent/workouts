/// <reference types="vite/client" />

import { WOD_NOTES_LENGTH } from "@foundry/core";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

async function setup() {
	const t = convexTest(schema, modules);
	const athlete = t.withIdentity({ subject: "alice" });
	const wodId = await athlete.mutation(api.wods.create, {
		name: "Grace",
		type: "forTime",
		movements: [{ name: "Clean and jerk", reps: 30, weight: 60, unit: "kg" }],
	});
	const sessionId = await athlete.mutation(api.workoutSessions.create, {});
	return { t, athlete, wodId, sessionId };
}

describe("WOD results", () => {
	it("needs a signed-in caller", async () => {
		const { t, wodId, sessionId } = await setup();
		for (const call of [
			() => t.query(api.wodResults.listForWod, { wodId }),
			() => t.query(api.wodResults.listForSession, { sessionId }),
			() => t.query(api.wodResults.getBest, { wodId }),
			() =>
				t.mutation(api.wodResults.log, {
					wodId,
					rxScaled: "rx",
					timeSeconds: 200,
				}),
		])
			await expect(call()).rejects.toMatchObject({
				data: { code: "unauthenticated" },
			});
	});

	it("returns results in their stored shape, with and without a session", async () => {
		const { athlete, wodId, sessionId } = await setup();
		expect(await athlete.query(api.wodResults.getBest, { wodId })).toBeNull();
		const plain = await athlete.mutation(api.wodResults.log, {
			wodId,
			date: 1,
			rxScaled: "scaled",
			timeSeconds: 300,
		});
		const inSession = await athlete.mutation(api.wodResults.log, {
			wodId,
			sessionId,
			date: 2,
			rxScaled: "rx",
			timeSeconds: 240,
			timeCapped: false,
			notes: "Unbroken",
		});
		const results = await athlete.query(api.wodResults.listForWod, { wodId });
		expect(results.map((result) => result._id)).toEqual([plain, inSession]);
		expect(results[0]).toEqual({
			_id: plain,
			_creationTime: expect.any(Number),
			userId: "alice",
			wodId,
			date: 1,
			rxScaled: "scaled",
			timeSeconds: 300,
		});
		expect(
			await athlete.query(api.wodResults.listForSession, { sessionId }),
		).toEqual([results[1]]);
		expect(await athlete.query(api.wodResults.getBest, { wodId })).toEqual(
			results[1],
		);
		expect(
			await athlete.mutation(api.wodResults.remove, { id: inSession }),
		).toBeNull();
		expect(await athlete.query(api.wodResults.getBest, { wodId })).toEqual(
			results[0],
		);
	});

	it("hides another athlete's results", async () => {
		const { t, athlete, wodId, sessionId } = await setup();
		const id = await athlete.mutation(api.wodResults.log, {
			wodId,
			sessionId,
			rxScaled: "rx",
			timeSeconds: 240,
		});
		const bob = t.withIdentity({ subject: "bob" });
		expect(
			await bob.query(api.wodResults.listForSession, { sessionId }),
		).toEqual([]);
		await expect(bob.mutation(api.wodResults.remove, { id })).rejects.toThrow();
	});
});

describe("WOD result notes (APP-2283)", () => {
	it("accepts notes up to the cap and refuses longer ones", async () => {
		const { athlete, wodId, sessionId } = await setup();
		const log = (notes: string) =>
			athlete.mutation(api.wodResults.log, {
				wodId,
				sessionId,
				rxScaled: "rx",
				timeSeconds: 200,
				notes,
			});
		await expect(log("x".repeat(WOD_NOTES_LENGTH))).resolves.toBeDefined();
		await expect(log("x".repeat(WOD_NOTES_LENGTH + 1))).rejects.toMatchObject({
			data: { code: "notesTooLong", field: "notes" },
		});
		expect(
			await athlete.query(api.wodResults.listForSession, { sessionId }),
		).toHaveLength(1);
	});

	it("keeps an older result with longer notes readable", async () => {
		const { t, athlete, wodId, sessionId } = await setup();
		await t.run((ctx) =>
			ctx.db.insert("wodResults", {
				userId: "alice",
				wodId,
				sessionId,
				date: Date.now(),
				rxScaled: "rx",
				timeSeconds: 200,
				notes: "x".repeat(600_000),
			}),
		);
		const [result] = await athlete.query(api.wodResults.listForSession, {
			sessionId,
		});
		expect(result?.notes).toHaveLength(600_000);
	});
});
