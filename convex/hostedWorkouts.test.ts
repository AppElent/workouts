/// <reference types="vite/client" />

import { HOSTED_LEVELS } from "@foundry/core";
import { SHIPPED_EXERCISES } from "@foundry/core/exercises";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

it("leaves unnamed athletes for the clients to label, marking the host", async () => {
	const t = convexTest(schema, modules);
	const host = t.withIdentity({ subject: "host" });
	const id = await host.mutation(api.hostedWorkouts.createDraft, {
		title: "Friday lift",
		hostParticipation: "hostAndParticipate",
		template: {
			strengthBlocks: [],
			wodBlocks: [
				{
					blockId: "max",
					name: "Max clean",
					type: "load",
					levels: HOSTED_LEVELS.map((level) => ({
						level,
						label: level,
						movements: [{ name: "Clean" }],
					})),
				},
			],
		},
	});
	await host.mutation(api.hostedWorkouts.open, { id });
	const mine = await host.query(api.hostedWorkouts.getMine, { id });
	if (!mine) throw new Error("Hosted workout missing");
	expect(mine.participants).toHaveLength(1);
	expect(mine.participants[0]).not.toHaveProperty("displayName");
	const score = {
		wodBlockId: "max",
		level: "rx" as const,
		load: 100,
		loadUnit: "kg" as const,
	};
	await host.mutation(api.hostedWorkoutSubmissions.submitForSession, {
		sessionId: mine.participants[0].sessionId,
		...score,
	});
	await t.mutation(api.hostedWorkoutSubmissions.submitGuest, {
		token: mine.hosted.joinToken,
		guestName: "Sam",
		...score,
	});
	const board = await t.query(api.hostedWorkouts.getByJoinToken, {
		token: mine.hosted.joinToken,
	});
	expect(
		board?.submissions.map(({ athleteName, byHost }) => ({
			athleteName,
			byHost,
		})),
	).toEqual(
		expect.arrayContaining([
			{ athleteName: null, byHost: true },
			{ athleteName: "Sam", byHost: false },
		]),
	);
});

const levels = HOSTED_LEVELS.map((level) => ({
	level,
	label: level,
	movements: [{ name: "Thruster" }],
}));

/** A draft with every optional field set, beside blocks without any. */
async function fullDraft() {
	const t = convexTest(schema, modules);
	const host = t.withIdentity({ subject: "host" });
	const wodId = await host.mutation(api.wods.create, {
		name: "Fran",
		type: "forTime",
		movements: [{ name: "Thruster" }],
	});
	const draft = {
		title: "Friday lift",
		notes: "Bring chalk",
		scheduledAt: 1_000,
		hostParticipation: "hostAndParticipate" as const,
		template: {
			strengthBlocks: [
				{
					blockId: "bench",
					exerciseId: "shipped:exercise:barbell-bench-press",
					exerciseName: "Bench press",
					instructions: "Pause each rep",
					defaultSets: 3,
					defaultReps: 5,
					defaultWeight: 60,
					unit: "kg" as const,
					percentageOfOneRepMax: 70,
				},
				{ blockId: "free", exerciseName: "Anything" },
			],
			wodBlocks: [
				{
					blockId: "fran",
					wodId,
					name: "Fran",
					type: "forTime" as const,
					timeCapSeconds: 600,
					levels,
				},
				{ blockId: "max", name: "Max clean", type: "load" as const, levels },
			],
		},
	};
	const id = await host.mutation(api.hostedWorkouts.createDraft, draft);
	return { t, host, id, draft };
}

describe("return shapes", () => {
	it("needs a signed-in caller for everything but the join link", async () => {
		const { t, id, draft } = await fullDraft();
		for (const call of [
			() => t.mutation(api.hostedWorkouts.createDraft, draft),
			() => t.query(api.hostedWorkouts.listMine, {}),
			() => t.query(api.hostedWorkouts.getMine, { id }),
			() => t.mutation(api.hostedWorkouts.updateDraft, { id, ...draft }),
			() => t.mutation(api.hostedWorkouts.open, { id }),
			() => t.mutation(api.hostedWorkouts.close, { id }),
			() => t.mutation(api.hostedWorkouts.remove, { id }),
		])
			await expect(call()).rejects.toMatchObject({
				data: { code: "unauthenticated" },
			});
		expect(
			await t.query(api.hostedWorkouts.getByJoinToken, { token: "unknown" }),
		).toBeNull();
	});

	it("returns the host's workouts as stored, with and without optional fields", async () => {
		const { t, host, id, draft } = await fullDraft();
		const bareId = await host.mutation(api.hostedWorkouts.createDraft, {
			title: "Bare",
			hostParticipation: "hostOnly",
			template: {
				strengthBlocks: [{ blockId: "free", exerciseName: "Anything" }],
				wodBlocks: [],
			},
		});
		const stored = {
			_creationTime: expect.any(Number),
			hostUserId: "host",
			status: "draft",
			joinToken: expect.any(String),
			createdAt: expect.any(Number),
		};
		const mine = await host.query(api.hostedWorkouts.listMine, {});
		expect(mine).toEqual([
			{
				...stored,
				_id: bareId,
				title: "Bare",
				hostParticipation: "hostOnly",
				template: {
					strengthBlocks: [{ blockId: "free", exerciseName: "Anything" }],
					wodBlocks: [],
				},
			},
			{ ...stored, _id: id, ...draft },
		]);
		expect(await host.query(api.hostedWorkouts.getMine, { id })).toEqual({
			hosted: mine[1],
			participants: [],
			submissions: [],
		});
		expect(
			await t
				.withIdentity({ subject: "bob" })
				.query(api.hostedWorkouts.getMine, { id }),
		).toBeNull();
		// A draft is not public yet.
		expect(
			await t.query(api.hostedWorkouts.getByJoinToken, {
				token: mine[1].joinToken,
			}),
		).toBeNull();
	});

	it("updates, opens, closes and removes a workout, returning null", async () => {
		const { t, host, id, draft } = await fullDraft();
		expect(
			await host.mutation(api.hostedWorkouts.updateDraft, {
				id,
				...draft,
				title: " Saturday lift ",
				notes: undefined,
			}),
		).toBeNull();
		expect(await host.mutation(api.hostedWorkouts.open, { id })).toBeNull();
		const opened = await host.query(api.hostedWorkouts.getMine, { id });
		expect(opened?.hosted).toMatchObject({
			title: "Saturday lift",
			status: "open",
			openedAt: expect.any(Number),
		});
		expect(opened?.hosted).not.toHaveProperty("notes");
		expect(await host.mutation(api.hostedWorkouts.close, { id })).toBeNull();
		expect(
			(await host.query(api.hostedWorkouts.getMine, { id }))?.hosted,
		).toMatchObject({ status: "closed", closedAt: expect.any(Number) });
		expect(await host.mutation(api.hostedWorkouts.remove, { id })).toBeNull();
		expect(await host.query(api.hostedWorkouts.listMine, {})).toEqual([]);
		expect(
			await t.run((ctx) => ctx.db.query("hostedWorkoutParticipants").collect()),
		).toEqual([]);
	});

	it("keeps guest keys, accounts and library ids out of what it returns", async () => {
		const { t, host, id, draft } = await fullDraft();
		await host.mutation(api.hostedWorkouts.open, { id });
		const opened = await host.query(api.hostedWorkouts.getMine, { id });
		if (!opened) throw new Error("Hosted workout missing");
		const token = opened.hosted.joinToken;
		await t.mutation(api.hostedWorkoutSubmissions.submitGuest, {
			token,
			guestName: "Sam",
			guestKey: "sams-browser-key",
			wodBlockId: "fran",
			level: "rx",
			timeSeconds: 240,
			timeCapped: false,
			notes: "Unbroken",
		});
		await host.mutation(api.hostedWorkoutSubmissions.submitForSession, {
			sessionId: opened.participants[0].sessionId,
			wodBlockId: "max",
			level: "rx",
			load: 100,
			loadUnit: "kg",
		});
		// The key is stored, so its absence below is the query leaving it out.
		expect(
			await t.run(async (ctx) =>
				(await ctx.db.query("hostedWorkoutSubmissions").collect()).map(
					(row) => row.guestKey ?? null,
				),
			),
		).toContain("sams-browser-key");

		const mine = await host.query(api.hostedWorkouts.getMine, { id });
		expect(mine?.submissions).toHaveLength(2);
		for (const submission of mine?.submissions ?? [])
			expect(submission).not.toHaveProperty("guestKey");
		expect(mine?.submissions).toContainEqual(
			expect.objectContaining({
				participantId: opened.participants[0]._id,
				wodId: expect.any(String),
				wodResultId: expect.any(String),
			}),
		);

		const board = await t.query(api.hostedWorkouts.getByJoinToken, { token });
		const [bench, free] = draft.template.strengthBlocks;
		const [fran, max] = draft.template.wodBlocks;
		const { exerciseId: _exerciseId, ...publicBench } = bench;
		const { wodId: _wodId, ...publicFran } = fran;
		expect(board?.hosted).toEqual({
			title: "Friday lift",
			notes: "Bring chalk",
			scheduledAt: 1_000,
			status: "open",
			template: {
				strengthBlocks: [publicBench, free],
				wodBlocks: [publicFran, max],
			},
		});
		expect(board?.submissions).toHaveLength(2);
		expect(board?.submissions).toEqual(
			expect.arrayContaining([
				{
					athleteName: "Sam",
					byHost: false,
					guestName: "Sam",
					wodBlockId: "fran",
					level: "rx",
					timeSeconds: 240,
					timeCapped: false,
					notes: "Unbroken",
					submittedAt: expect.any(Number),
				},
				{
					athleteName: null,
					byHost: true,
					wodBlockId: "max",
					level: "rx",
					load: 100,
					loadUnit: "kg",
					submittedAt: expect.any(Number),
				},
			]),
		);
	});

	it("returns rounds, reps and an athlete's chosen name", async () => {
		const t = convexTest(schema, modules);
		const host = t.withIdentity({ subject: "host" });
		const id = await host.mutation(api.hostedWorkouts.createDraft, {
			title: "Cindy",
			hostParticipation: "hostOnly",
			template: {
				strengthBlocks: [],
				wodBlocks: [{ blockId: "cindy", name: "Cindy", type: "amrap", levels }],
			},
		});
		await host.mutation(api.hostedWorkouts.open, { id });
		const opened = await host.query(api.hostedWorkouts.getMine, { id });
		if (!opened) throw new Error("Hosted workout missing");
		const token = opened.hosted.joinToken;
		const alice = t.withIdentity({ subject: "alice" });
		const sessionId = await alice.mutation(api.hostedWorkoutParticipants.join, {
			token,
			displayName: "Alice",
		});
		const score = { level: "rx" as const, rounds: 12, reps: 7 };
		await alice.mutation(api.hostedWorkoutSubmissions.submitForSession, {
			sessionId,
			wodBlockId: "cindy",
			...score,
		});

		const mine = await host.query(api.hostedWorkouts.getMine, { id });
		expect(mine?.participants).toEqual([
			expect.objectContaining({ sessionId, displayName: "Alice" }),
		]);
		expect(mine?.submissions).toEqual([expect.objectContaining(score)]);
		const board = await t.query(api.hostedWorkouts.getByJoinToken, { token });
		expect(board?.submissions).toEqual([
			{
				athleteName: "Alice",
				byHost: false,
				wodBlockId: "cindy",
				...score,
				submittedAt: expect.any(Number),
			},
		]);
	});
});

it("refuses a template with more Planned Sets than a session holds (APP-2283)", async () => {
	const host = convexTest(schema, modules).withIdentity({ subject: "host" });
	const block = (index: number, defaultSets: number) => ({
		blockId: `block-${index}`,
		exerciseId: SHIPPED_EXERCISES[index]?._id ?? "",
		exerciseName: `Lift ${index}`,
		defaultSets,
		defaultReps: 5,
		defaultWeight: 60,
		unit: "kg" as const,
	});
	const draft = (strengthBlocks: ReturnType<typeof block>[]) =>
		host.mutation(api.hostedWorkouts.createDraft, {
			title: "Volume day",
			hostParticipation: "hostOnly",
			template: { strengthBlocks, wodBlocks: [] },
		});
	const full = Array.from({ length: 5 }, (_, index) => block(index, 100));
	await expect(draft(full)).resolves.toBeDefined();
	await expect(draft([...full, block(5, 1)])).rejects.toMatchObject({
		data: { code: "sessionTooLarge", field: "plannedSets" },
	});
});
