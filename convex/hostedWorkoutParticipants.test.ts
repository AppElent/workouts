/// <reference types="vite/client" />

import { HOSTED_LEVELS } from "@foundry/core";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

async function openWorkout() {
	const t = convexTest(schema, modules);
	const host = t.withIdentity({ subject: "host" });
	const wodId = await host.mutation(api.wods.create, {
		name: "Fran",
		type: "forTime",
		movements: [{ name: "Thruster" }],
	});
	const id = await host.mutation(api.hostedWorkouts.createDraft, {
		title: "Friday lift",
		notes: "Bring chalk",
		scheduledAt: 1_000,
		hostParticipation: "hostOnly",
		template: {
			strengthBlocks: [
				{
					blockId: "bench",
					exerciseId: "shipped:exercise:barbell-bench-press",
					exerciseName: "Bench press",
					defaultSets: 3,
					defaultReps: 5,
					defaultWeight: 60,
					unit: "kg",
				},
				{ blockId: "free", exerciseName: "Anything" },
			],
			wodBlocks: [
				{
					blockId: "fran",
					wodId,
					name: "Fran",
					type: "forTime",
					timeCapSeconds: 600,
					levels: HOSTED_LEVELS.map((level) => ({
						level,
						label: level,
						movements: [{ name: "Thruster" }],
					})),
				},
			],
		},
	});
	await host.mutation(api.hostedWorkouts.open, { id });
	const mine = await host.query(api.hostedWorkouts.getMine, { id });
	if (!mine) throw new Error("Hosted workout missing");
	return { t, id, token: mine.hosted.joinToken };
}

describe("hosted workout participants", () => {
	it("needs a signed-in caller", async () => {
		const { t, id, token } = await openWorkout();
		await expect(
			t.mutation(api.hostedWorkoutParticipants.join, { token }),
		).rejects.toMatchObject({ data: { code: "unauthenticated" } });
		await expect(
			t.query(api.hostedWorkoutParticipants.getMyParticipant, {
				hostedWorkoutId: id,
			}),
		).rejects.toMatchObject({ data: { code: "unauthenticated" } });
	});

	it("joins once and returns the participant with and without a name", async () => {
		const { t, id, token } = await openWorkout();
		const alice = t.withIdentity({ subject: "alice" });
		const bob = t.withIdentity({ subject: "bob" });
		expect(
			await alice.query(api.hostedWorkoutParticipants.getMyParticipant, {
				hostedWorkoutId: id,
			}),
		).toBeNull();
		const sessionId = await alice.mutation(api.hostedWorkoutParticipants.join, {
			token,
			displayName: " Alice ",
		});
		expect(
			await alice.mutation(api.hostedWorkoutParticipants.join, { token }),
		).toBe(sessionId);
		expect(
			await alice.query(api.hostedWorkoutParticipants.getMyParticipant, {
				hostedWorkoutId: id,
			}),
		).toEqual({
			_id: expect.any(String),
			_creationTime: expect.any(Number),
			hostedWorkoutId: id,
			userId: "alice",
			sessionId,
			joinedAt: expect.any(Number),
			displayName: "Alice",
		});
		await bob.mutation(api.hostedWorkoutParticipants.join, {
			token,
			displayName: "  ",
		});
		expect(
			await bob.query(api.hostedWorkoutParticipants.getMyParticipant, {
				hostedWorkoutId: id,
			}),
		).not.toHaveProperty("displayName");
	});

	it("returns the hosted workout for the athlete's own session only, without ids", async () => {
		const { t, token } = await openWorkout();
		const alice = t.withIdentity({ subject: "alice" });
		const sessionId = await alice.mutation(api.hostedWorkoutParticipants.join, {
			token,
		});
		const data = await alice.query(api.hostedWorkoutParticipants.getBySession, {
			sessionId,
		});
		expect(data).toMatchObject({
			hosted: {
				title: "Friday lift",
				notes: "Bring chalk",
				scheduledAt: 1_000,
				status: "open",
			},
		});
		expect(data?.hosted).not.toHaveProperty("joinToken");
		expect(data?.hosted.template.wodBlocks[0]).not.toHaveProperty("wodId");
		expect(data?.hosted.template.strengthBlocks[1]).toEqual({
			blockId: "free",
			exerciseName: "Anything",
		});
		expect(
			await t
				.withIdentity({ subject: "bob" })
				.query(api.hostedWorkoutParticipants.getBySession, { sessionId }),
		).toBeNull();
		await expect(
			t.query(api.hostedWorkoutParticipants.getBySession, { sessionId }),
		).rejects.toMatchObject({ data: { code: "unauthenticated" } });
	});
});
