/// <reference types="vite/client" />

import rateLimiter from "@convex-dev/rate-limiter/test";
import { SHIPPED_EXERCISES } from "@foundry/core/exercises";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { deletePersonalData, exportTables } from "./lib/personalData";
import { bearerKey, hashWatchKey } from "./lib/watchKeys";
import schema from "./schema";
import { LAST_SEEN_STEP_MS, MAX_WATCHES } from "./watch";

/**
 * A paired Apple Watch (APP-1179, docs/contracts/watch-api.md). The promises:
 * only the key's hash is kept, anything that ends the pairing ends the key on
 * the very next call, nothing of another person is reachable with it, and a
 * change sent twice happens once.
 */

const modules = import.meta.glob("./**/*.*s");
const SITE = "https://foundry.convex.site";
const SESSION = "sess_alicephone";
const bench = SHIPPED_EXERCISES[0]._id;
const row = SHIPPED_EXERCISES[1]._id;

beforeEach(() => vi.stubEnv("CONVEX_SITE_URL", SITE));
afterEach(() => {
	vi.unstubAllEnvs();
	vi.useRealTimers();
});

function setup() {
	const t = convexTest(schema, modules);
	rateLimiter.register(t);
	return {
		t,
		alice: t.withIdentity({ subject: "alice" }),
		bob: t.withIdentity({ subject: "bob" }),
	};
}

type T = ReturnType<typeof setup>["t"];

async function pair(
	user: ReturnType<typeof setup>["alice"],
	installId = "install-alice-1",
) {
	return user.mutation(api.watch.pair, { installId, sessionId: SESSION });
}

// biome-ignore lint/suspicious/noExplicitAny: the routes answer loose JSON.
type Json = any;

const read = async (response: Response): Promise<Json> => response.json();

function get(t: T, key: string | null, path: string) {
	return t.fetch(`/watch/v1/${path}`, {
		method: "GET",
		headers: key ? { authorization: `Bearer ${key}` } : {},
	});
}

async function send(t: T, key: string, changes: unknown[]) {
	const response = await t.fetch("/watch/v1/changes", {
		method: "POST",
		headers: {
			authorization: `Bearer ${key}`,
			"content-type": "application/json",
		},
		body: JSON.stringify({ changes }),
	});
	return { response, body: await read(response) };
}

describe("pairing", () => {
	it("returns the key once and keeps only its hash", async () => {
		const { t, alice } = setup();
		const { deviceId, key, siteUrl } = await pair(alice);
		expect(key).toMatch(/^fw_[0-9a-f]{64}$/);
		expect(siteUrl).toBe(SITE);
		const rows = await t.run((ctx) => ctx.db.query("watchDevices").collect());
		expect(rows).toHaveLength(1);
		expect(rows[0]._id).toBe(deviceId);
		expect(rows[0].keyHash).toBe(await hashWatchKey(key));
		expect(JSON.stringify(rows)).not.toContain(key);
		expect(
			JSON.stringify(await alice.query(api.watch.devices, {})),
		).not.toContain(rows[0].keyHash);
	});

	it("replaces the key of the same install", async () => {
		const { t, alice } = setup();
		const first = await pair(alice);
		const second = await pair(alice);
		expect((await get(t, first.key, "home")).status).toBe(401);
		expect((await get(t, second.key, "home")).status).toBe(200);
		expect(await alice.query(api.watch.devices, {})).toHaveLength(1);
	});

	it("keeps at most ten watches, dropping the least recently seen", async () => {
		const { t, alice } = setup();
		const first = await pair(alice, "install-0000");
		for (let i = 1; i <= MAX_WATCHES; i++)
			await pair(alice, `install-${1000 + i}`);
		const devices = await alice.query(api.watch.devices, {});
		expect(devices).toHaveLength(MAX_WATCHES);
		expect(devices.map((d) => d.installId)).not.toContain("install-0000");
		expect((await get(t, first.key, "home")).status).toBe(401);
	});

	it("refuses connected apps, bad ids and too many pairings", async () => {
		const { t, alice } = setup();
		const app = t.withIdentity({
			subject: "alice",
			client_id: "mcp-client",
			scope: "foundry:read foundry:write",
		});
		await expect(pair(app)).rejects.toThrow("Connected apps");
		await expect(app.query(api.watch.devices, {})).rejects.toThrow();
		await expect(
			alice.mutation(api.watch.pair, { installId: "x", sessionId: SESSION }),
		).rejects.toMatchObject({ data: { code: "invalid", field: "installId" } });
		await expect(
			alice.mutation(api.watch.pair, {
				installId: "install-alice-1",
				sessionId: "nope",
			}),
		).rejects.toMatchObject({ data: { code: "invalid", field: "sessionId" } });
		for (let i = 0; i < 20; i++) await pair(alice);
		await expect(pair(alice)).rejects.toMatchObject({
			data: { code: "limit" },
		});
		await expect(
			t.mutation(api.watch.pair, {
				installId: "install-anon-1",
				sessionId: SESSION,
			}),
		).rejects.toThrow();
	});
});

describe("ending a key", () => {
	it("revoke, sign-out and Clerk's session end refuse the next call", async () => {
		const { t, alice, bob } = setup();
		const a = await pair(alice);
		// Somebody else's id says nothing and changes nothing.
		await bob.mutation(api.watch.revoke, { deviceId: a.deviceId });
		expect((await get(t, a.key, "home")).status).toBe(200);
		await alice.mutation(api.watch.revoke, { deviceId: a.deviceId });
		const revoked = await get(t, a.key, "session");
		expect(revoked.status).toBe(401);
		expect(revoked.headers.get("www-authenticate")).toBe("Bearer");
		expect(await read(revoked)).toMatchObject({ kind: "watch:not-signed-in" });

		const b = await pair(alice);
		await alice.mutation(api.watch.forgetSession, { sessionId: "sess_other" });
		expect((await get(t, b.key, "home")).status).toBe(200);
		await alice.mutation(api.watch.forgetSession, { sessionId: SESSION });
		expect((await get(t, b.key, "home")).status).toBe(401);

		const c = await pair(alice);
		await t.mutation(internal.watch.forgetSessionOf, {
			userId: "bob",
			sessionId: SESSION,
		});
		expect((await get(t, c.key, "home")).status).toBe(200);
		await t.mutation(internal.watch.forgetSessionOf, {
			userId: "alice",
			sessionId: SESSION,
		});
		expect((await get(t, c.key, "home")).status).toBe(401);
	});

	it("account deletion and Clear test data delete watches; export leaves them out", async () => {
		const { t, alice } = setup();
		const { key } = await pair(alice);
		expect(exportTables).not.toContain("watchDevices");
		await t.run((ctx) =>
			deletePersonalData(ctx, "alice", { budget: 100, keepPreferences: true }),
		);
		expect((await get(t, key, "home")).status).toBe(401);
		const again = await pair(alice);
		await t.run((ctx) =>
			deletePersonalData(ctx, "alice", { budget: 100, keepPreferences: false }),
		);
		expect((await get(t, again.key, "home")).status).toBe(401);
	});
});

describe("routes", () => {
	it("refuses a missing or malformed key and answers JSON without caching", async () => {
		const { t, alice } = setup();
		expect((await get(t, null, "home")).status).toBe(401);
		expect((await get(t, "fw_123", "home")).status).toBe(401);
		expect(bearerKey(`Bearer fw_${"a".repeat(64)} extra`)).toBeNull();
		const unknown = await get(t, `fw_${"0".repeat(64)}`, "home");
		expect(unknown.status).toBe(401);
		const { key } = await pair(alice);
		const ok = await get(t, key, "home");
		expect(ok.status).toBe(200);
		expect(ok.headers.get("cache-control")).toBe("no-store");
		expect(ok.headers.get("content-type")).toContain("application/json");
		expect((await get(t, key, "home?date=2026-13-40")).status).toBe(400);
	});

	it("reads home, session and routines of the key's own person only", async () => {
		const { t, alice, bob } = setup();
		const routineId = await alice.mutation(api.routines.create, {
			name: "Push A",
			exercises: [
				{
					exerciseId: bench,
					defaultSets: 3,
					defaultReps: 8,
					defaultWeight: 80,
				},
			],
		});
		await bob.mutation(api.routines.create, {
			name: "Bob's",
			exercises: [{ exerciseId: bench, defaultSets: 1, defaultReps: 5 }],
		});
		await alice.mutation(api.nutritionGoals.replace, {
			effectiveFrom: "2026-12-01",
			goals: [
				{ nutrient: "energy", direction: "max", target: 2300 },
				{ nutrient: "protein", direction: "min", target: 160 },
			],
		});
		const { key } = await pair(alice);

		const home = await read(await get(t, key, "home?date=2026-12-07"));
		expect(home).toMatchObject({
			version: 1,
			session: null,
			nutrition: {
				date: "2026-12-07",
				energy: { goal: 2300, eaten: 0, left: 2300 },
				protein: { goal: 160, left: 160 },
			},
			week: { from: "2026-12-07", sessions: 0 },
			nextRoutine: { id: routineId, name: "Push A", lastDoneAt: null },
		});

		const routines = await read(await get(t, key, "routines"));
		expect(routines.routines).toEqual([
			{ id: routineId, name: "Push A", exerciseCount: 1, lastDoneAt: null },
		]);
		expect(await read(await get(t, key, "session"))).toEqual({
			version: 1,
			session: null,
		});

		await alice.mutation(api.routines.startSession, { routineId });
		const { session } = await read(await get(t, key, "session"));
		expect(session).toMatchObject({
			name: "Push A",
			routineId,
			exercises: [
				{
					exerciseId: bench,
					unit: "kg",
					planned: [
						{ weight: 80, reps: 8 },
						{ weight: 80, reps: 8 },
						{ weight: 80, reps: 8 },
					],
					logged: [],
					lastTime: [],
				},
			],
		});
		expect(session.exercises[0].step).toBeGreaterThan(0);
	});

	it("answers home's nutrition as the phone's diary, the week and the routines", async () => {
		const { t, alice } = setup();
		const create = (name: string) =>
			alice.mutation(api.routines.create, {
				name,
				exercises: [{ exerciseId: bench, defaultSets: 3, defaultReps: 8 }],
			});
		const push = await create("Push A");
		const legs = await create("Benen");
		const pull = await create("Pull A");
		// A range counts toward its maximum, whichever bound is stored first.
		await alice.mutation(api.nutritionGoals.replace, {
			effectiveFrom: "2026-12-01",
			goals: [
				{ nutrient: "energy", direction: "min", target: 1800 },
				{ nutrient: "energy", direction: "max", target: 2300 },
				{ nutrient: "protein", direction: "min", target: 160 },
			],
		});
		const eat = (date: string, energy: number, protein: number) =>
			alice.mutation(api.nutritionDiary.applyOperation, {
				operationId: `eat-${date}-${energy}`,
				expectedSubject: "alice",
				operation: {
					kind: "create",
					entry: {
						clientEntryId: `entry-${date}-${energy}`,
						date,
						meal: "lunch",
						name: { en: "Meal", nl: "Maaltijd" },
						serving: { en: "Serving", nl: "Portie" },
						quantity: 1,
						amount: 100,
						baseUnit: "g",
						nutrients: {
							energy: { kind: "value", amount: energy },
							protein: { kind: "value", amount: protein },
							carbs: { kind: "value", amount: 0 },
							fat: { kind: "value", amount: 0 },
							saturatedFat: { kind: "value", amount: 0 },
							fibre: { kind: "value", amount: 0 },
							sugars: { kind: "value", amount: 0 },
							salt: { kind: "value", amount: 0 },
						},
						provenance: { source: "oneOff" },
					},
				},
			});
		await eat("2026-12-08", 999, 99);
		await eat("2026-12-09", 460, 48);
		const at = (iso: string) => Date.parse(iso);
		const session = (
			routineId: typeof push | undefined,
			start: string,
			minutes: number,
		) =>
			t.run((ctx) =>
				ctx.db.insert("workoutSessions", {
					userId: "alice",
					date: at(start),
					startTime: at(start),
					endTime: at(start) + minutes * 60_000,
					routineId,
					status: "completed",
				}),
			);
		await session(pull, "2026-12-04T18:00:00+01:00", 40);
		// Sunday 23:30 in Amsterdam is last week; Monday 00:30 is this week.
		await session(push, "2026-12-06T23:30:00+01:00", 20);
		await session(legs, "2026-12-07T00:30:00+01:00", 30);
		await t.run(async (ctx) => {
			for (const [index, [sport, iso]] of (
				[
					["running", "2026-12-08T07:00:00+01:00"],
					["cycling", "2026-12-09T07:00:00+01:00"],
					["running", "2026-12-06T07:00:00+01:00"],
				] as const
			).entries())
				await ctx.db.insert("activities", {
					userId: "alice",
					clientEntryId: `activity-${index}`,
					sport,
					occurredAt: at(iso),
					durationSeconds: 1800,
					createdAt: 1,
					updatedAt: 1,
				});
		});
		const { key } = await pair(alice);
		const path = "home?date=2026-12-09&utcOffsetMinutes=60";

		expect(await read(await get(t, key, path))).toMatchObject({
			nutrition: {
				energy: {
					goal: 2300,
					direction: "max",
					eaten: 460,
					left: 1840,
					approximate: false,
					incomplete: false,
				},
				protein: { goal: 160, direction: "min", eaten: 48, left: 112 },
			},
			week: { from: "2026-12-07", sessions: 1, runs: 1, rides: 1 },
			nextRoutine: { id: pull, name: "Pull A", doneToday: false },
			doneRoutine: null,
		});

		await eat("2026-12-09", 2050, 120);
		await session(legs, "2026-12-09T07:00:00+01:00", 52);
		await session(undefined, "2026-12-09T12:00:00+01:00", 10);
		const evening = await read(await get(t, key, path));
		expect(evening).toMatchObject({
			nutrition: { energy: { left: -210 }, protein: { left: -8 } },
			week: { sessions: 3 },
			nextRoutine: { id: pull },
		});
		expect(evening.doneRoutine).toEqual({
			id: legs,
			name: "Benen",
			minutes: 52,
		});
		// The next day it is no longer "done today".
		expect(
			(
				await read(
					await get(t, key, "home?date=2026-12-10&utcOffsetMinutes=60"),
				)
			).doneRoutine,
		).toBeNull();
	});

	it("picks a routine never done before the one not done longest", async () => {
		const { t, alice } = setup();
		const { key } = await pair(alice);
		const home = async () => read(await get(t, key, "home?date=2026-12-09"));
		expect(await home()).toMatchObject({
			nutrition: { energy: null, protein: null },
			nextRoutine: null,
			doneRoutine: null,
		});
		const exercises = [{ exerciseId: bench, defaultSets: 1, defaultReps: 5 }];
		const done = await alice.mutation(api.routines.create, {
			name: "Done",
			exercises,
		});
		await t.run((ctx) =>
			ctx.db.insert("workoutSessions", {
				userId: "alice",
				date: 1,
				startTime: 1,
				endTime: 2,
				routineId: done,
				status: "completed",
			}),
		);
		expect((await home()).nextRoutine).toMatchObject({ name: "Done" });
		await alice.mutation(api.routines.create, { name: "New", exercises });
		expect((await home()).nextRoutine).toMatchObject({
			name: "New",
			lastDoneAt: null,
		});
	});

	it("offers the rotation's next routine with its position (APP-2210)", async () => {
		const { t, alice } = setup();
		const { key } = await pair(alice);
		const home = async () => read(await get(t, key, "home?date=2026-12-09"));
		const exercises = [{ exerciseId: bench, defaultSets: 1, defaultReps: 5 }];
		const push = await alice.mutation(api.routines.create, {
			name: "Push",
			exercises,
		});
		const pull = await alice.mutation(api.routines.create, {
			name: "Pull",
			exercises,
		});
		// Without a rotation: the one not done longest, and no position.
		const before = (await home()).nextRoutine;
		expect(before).not.toHaveProperty("rotation");
		await alice.mutation(api.rotation.save, {
			routineIds: [pull, push, pull],
			nextIndex: 1,
			base: null,
		});
		expect((await home()).nextRoutine).toMatchObject({
			id: push,
			name: "Push",
			exerciseCount: 1,
			doneToday: false,
			rotation: { position: 2, total: 3 },
		});
		await alice.mutation(api.rotation.skip, { fromIndex: 1 });
		expect((await home()).nextRoutine).toMatchObject({
			id: pull,
			rotation: { position: 3, total: 3 },
		});
	});

	it("keeps the queued target through reconnect, replay and history", async () => {
		const { t, alice } = setup();
		const { key } = await pair(alice);
		const routineId = await alice.mutation(api.routines.create, {
			name: "Push",
			exercises: [{ exerciseId: bench, defaultSets: 2, defaultReps: 5 }],
		});
		const start = () =>
			alice.mutation(api.routines.startSession, { routineId });
		const sessionId = await start();
		await alice.mutation(api.workoutSessions.planExercise, {
			sessionId,
			exerciseId: bench,
			unit: "kg",
			plannedSets: [5, 8].map((reps) => ({ weight: 60, reps })),
		});
		const values = {
			sessionId,
			exerciseId: bench,
			weight: 60,
			reps: 5,
			unit: "kg" as const,
		};
		await alice.mutation(api.sets.add, {
			...values,
			operationId: "phone-first",
			setNumber: 1,
			setType: "working",
			plannedReps: 5,
		});
		const log = {
			...values,
			key: "watch-second",
			kind: "set.log",
			plannedReps: 8,
			loggedAt: Date.now(),
		};
		const { body } = await send(t, key, [
			log,
			log,
			{ ...log, plannedReps: 5 },
			{ ...log, plannedReps: "8" },
		]);
		expect(body.results).toMatchObject([
			{ ok: true },
			{ ok: true },
			{ kind: "watch:conflict" },
			{ kind: "watch:bad-request" },
		]);
		expect(body.results[1].setId).toBe(body.results[0].setId);
		const { session } = await read(await get(t, key, "session"));
		expect(session.exercises[0].logged).toMatchObject([
			{ reps: 5, plannedReps: 5 },
			{ reps: 5, plannedReps: 8 },
		]);
		await alice.mutation(api.workoutSessions.finish, { id: sessionId });
		const { sessions } = await alice.query(api.sets.suggestionHistory, {
			exerciseId: bench,
			sessionId: await start(),
		});
		expect(sessions[0]).toMatchObject({
			targetReps: [5, 8],
			sets: [{ reps: 5 }, { reps: 5 }],
		});
	});

	it("applies each change kind once, and refuses what is not the watch's", async () => {
		const { t, alice, bob } = setup();
		const { key } = await pair(alice);
		const start = { key: "start-0001", kind: "session.start" };
		const started = await send(t, key, [start]);
		expect(started.response.status).toBe(200);
		const { sessionId } = started.body.results[0];
		expect(started.body.results[0]).toMatchObject({
			key: "start-0001",
			ok: true,
		});
		// The same key again answers the same session and starts nothing.
		expect((await send(t, key, [start])).body.results[0].sessionId).toBe(
			sessionId,
		);
		const second = await send(t, key, [
			{ key: "start-0002", kind: "session.start" },
		]);
		expect(second.body.results[0]).toMatchObject({
			ok: false,
			kind: "watch:active-session-exists",
		});

		const log = {
			key: "set-00000001",
			kind: "set.log",
			sessionId,
			exerciseId: row,
			weight: 60,
			reps: 10,
			unit: "kg",
		};
		const batch = await send(t, key, [
			{
				key: "add-00000001",
				kind: "exercise.add",
				sessionId,
				exerciseId: bench,
			},
			log,
			log,
			{ ...log, key: "set-00000002", reps: 9 },
			{ ...log, key: "set-00000001", reps: 3 },
			{ ...log, exerciseId: bench },
			{ ...log, setType: "warmup" },
			{ key: "bad-00000001", kind: "set.log", sessionId },
		]);
		const [
			added,
			first,
			repeat,
			next,
			conflict,
			otherExercise,
			otherType,
			bad,
		] = batch.body.results;
		expect(added).toMatchObject({ ok: true, exerciseId: bench });
		expect(first.ok).toBe(true);
		expect(repeat.setId).toBe(first.setId);
		expect(next.ok).toBe(true);
		expect(conflict).toMatchObject({ ok: false, kind: "watch:conflict" });
		expect(otherExercise).toMatchObject({ ok: false, kind: "watch:conflict" });
		expect(otherType).toMatchObject({ ok: false, kind: "watch:conflict" });
		expect(bad).toMatchObject({ ok: false, kind: "watch:bad-request" });
		// The catalog's longest ids are past 64 characters.
		const long =
			"shipped:exercise:lying-close-grip-barbell-triceps-extension-behind-the-head";
		expect(
			(
				await send(t, key, [
					{
						key: "add-00000002",
						kind: "exercise.add",
						sessionId,
						exerciseId: long,
					},
				])
			).body.results[0],
		).toMatchObject({ ok: true, exerciseId: long });
		// The same key for another exercise is a conflict, not a second add.
		expect(
			(
				await send(t, key, [
					{
						key: "add-00000002",
						kind: "exercise.add",
						sessionId,
						exerciseId: bench,
					},
				])
			).body.results[0],
		).toMatchObject({ ok: false, kind: "watch:conflict" });
		// Nor across kinds: a set.log key is no exercise.add, and back.
		const crossed = await send(t, key, [
			{
				key: "set-00000001",
				kind: "exercise.add",
				sessionId,
				exerciseId: bench,
			},
			{ ...log, key: "add-00000002" },
		]);
		expect(crossed.body.results).toMatchObject([
			{ ok: false, kind: "watch:conflict" },
			{ ok: false, kind: "watch:conflict" },
		]);
		const sets = await t.run((ctx) => ctx.db.query("sets").collect());
		expect(sets.map((s) => [s.exerciseId, s.setNumber, s.reps])).toEqual([
			[row, 1, 10],
			[row, 2, 9],
		]);

		const { session } = await read(await get(t, key, "session"));
		expect(
			session.exercises.map((e: { exerciseId: string }) => e.exerciseId),
		).toEqual([bench, row, long]);
		expect(session.exercises[1].logged).toHaveLength(2);

		// Bob's watch cannot reach Alice's session.
		const bobKey = (await pair(bob, "install-bob-0001")).key;
		const stranger = await send(t, bobKey, [
			{ ...log, key: "bob-set-0001" },
			{ key: "bob-fin-0001", kind: "session.finish", sessionId },
		]);
		expect(stranger.body.results).toMatchObject([
			{ ok: false, kind: "watch:not-found" },
			{ ok: false, kind: "watch:not-found" },
		]);

		const finish = { key: "finish-00001", kind: "session.finish", sessionId };
		expect((await send(t, key, [finish])).body.results[0]).toMatchObject({
			ok: true,
			sessionId,
		});
		expect((await send(t, key, [finish])).body.results[0].ok).toBe(true);
		const late = await send(t, key, [{ ...log, key: "set-00000003" }]);
		expect(late.body.results[0]).toMatchObject({
			ok: false,
			kind: "watch:session-ended",
		});
		expect(await read(await get(t, key, "session"))).toMatchObject({
			session: null,
		});
		const home = await read(await get(t, key, "home"));
		expect(home.week.sessions).toBe(1);
		expect(home.week.volumeKg).toBe(60 * 10 + 60 * 9);

		const receipts = await t.run((ctx) =>
			ctx.db.query("operationReceipts").collect(),
		);
		expect(receipts.map((r) => r.kind)).toEqual(Array(4).fill("watchChange"));
	});

	it("refuses empty, oversized and malformed outboxes", async () => {
		const { t, alice } = setup();
		const { key } = await pair(alice);
		expect((await send(t, key, [])).response.status).toBe(400);
		const many = Array.from({ length: 51 }, (_, i) => ({
			key: `start-${1000 + i}`,
			kind: "session.start",
		}));
		expect((await send(t, key, many)).response.status).toBe(400);
		const huge = await t.fetch("/watch/v1/changes", {
			method: "POST",
			headers: { authorization: `Bearer ${key}` },
			body: "x".repeat(70 * 1024),
		});
		expect(huge.status).toBe(413);
		// Bytes, not characters: under 64 K characters, over 64 KB.
		const wide = await t.fetch("/watch/v1/changes", {
			method: "POST",
			headers: { authorization: `Bearer ${key}` },
			body: JSON.stringify({
				changes: [
					{ key: "start-0009", kind: "session.start", pad: "€".repeat(23_000) },
				],
			}),
		});
		expect(wide.status).toBe(413);
		const finishEmpty = await send(t, key, [
			{ key: "start-0001", kind: "session.start" },
		]);
		const { sessionId } = finishEmpty.body.results[0];
		expect(
			(
				await send(t, key, [
					{ key: "fin-000001", kind: "session.finish", sessionId },
				])
			).body.results[0],
		).toMatchObject({ ok: false, kind: "watch:empty-session" });
	});

	it("rate-limits a watch at 60 a minute with a burst of 120", async () => {
		// The limit refills by the clock, so a slow run would earn a 121st request.
		vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2026, 11, 7, 8) });
		const { t, alice } = setup();
		const { key } = await pair(alice);
		for (let i = 0; i < 120; i++)
			expect((await get(t, key, "routines")).status).toBe(200);
		const limited = await get(t, key, "routines");
		expect(limited.status).toBe(429);
		expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
		expect(await read(limited)).toMatchObject({ kind: "watch:rate-limited" });
	});

	it("writes lastSeenAt at most hourly", async () => {
		vi.useFakeTimers();
		vi.setSystemTime(Date.UTC(2026, 11, 7, 8));
		const { t, alice } = setup();
		const { key } = await pair(alice);
		await get(t, key, "home");
		const seen = async () =>
			(await alice.query(api.watch.devices, {}))[0].lastSeenAt;
		const first = await seen();
		expect(first).toBe(Date.UTC(2026, 11, 7, 8));
		vi.setSystemTime(Date.UTC(2026, 11, 7, 8, 30));
		await get(t, key, "home");
		expect(await seen()).toBe(first);
		vi.setSystemTime(Date.UTC(2026, 11, 7, 8) + LAST_SEEN_STEP_MS);
		await get(t, key, "home");
		expect(await seen()).toBe(Date.UTC(2026, 11, 7, 8) + LAST_SEEN_STEP_MS);
	});
});
