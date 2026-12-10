/// <reference types="vite/client" />

import { convexTest } from "convex-test";
import { expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

it("lists a catalog WOD that still carries a userId once", async () => {
	const t = convexTest(schema, modules);
	await t.run(async (ctx) => {
		const wod = { type: "forTime" as const, movements: [] };
		await ctx.db.insert("wods", {
			...wod,
			name: "Fran",
			isDefault: true,
			userId: "alice",
		});
		await ctx.db.insert("wods", {
			...wod,
			name: "Mine",
			isDefault: false,
			userId: "alice",
		});
	});
	const names = (
		await t.withIdentity({ subject: "alice" }).query(api.wods.list, {})
	).map((wod) => wod.name);
	expect(names).toEqual(["Fran", "Mine"]);
});

it("returns own and catalog WODs, and hides other athletes' WODs", async () => {
	const t = convexTest(schema, modules);
	const alice = t.withIdentity({ subject: "alice" });
	const catalogId = await t.run((ctx) =>
		ctx.db.insert("wods", {
			name: "Fran",
			type: "forTime",
			repScheme: "21-15-9",
			movements: [{ name: "Thruster", weight: 43, unit: "kg" }],
			isDefault: true,
		}),
	);
	const id = await alice.mutation(api.wods.create, {
		name: "Mine",
		type: "amrap",
		durationSeconds: 600,
		movements: [{ name: "Row", distance: 250, distanceUnit: "m" }],
	});
	expect(await alice.query(api.wods.getById, { id })).toEqual({
		_id: id,
		_creationTime: expect.any(Number),
		userId: "alice",
		name: "Mine",
		type: "amrap",
		durationSeconds: 600,
		movements: [{ name: "Row", distance: 250, distanceUnit: "m" }],
		isDefault: false,
	});
	expect(await t.query(api.wods.getById, { id: catalogId })).toMatchObject({
		name: "Fran",
	});
	expect(await t.query(api.wods.getById, { id })).toBeNull();
	expect(
		await t.withIdentity({ subject: "bob" }).query(api.wods.getById, { id }),
	).toBeNull();
	expect((await t.query(api.wods.list, {})).map((wod) => wod._id)).toEqual([
		catalogId,
	]);
});

it("updates and removes only the caller's own WODs", async () => {
	const t = convexTest(schema, modules);
	const alice = t.withIdentity({ subject: "alice" });
	await expect(
		t.mutation(api.wods.create, { name: "X", type: "load", movements: [] }),
	).rejects.toMatchObject({ data: { code: "unauthenticated" } });
	const id = await alice.mutation(api.wods.create, {
		name: "Mine",
		type: "load",
		movements: [],
	});
	expect(
		await alice.mutation(api.wods.update, {
			id,
			name: "Renamed",
			type: "load",
			description: "Heavy day",
			movements: [{ name: "Deadlift" }],
		}),
	).toBeNull();
	expect(await alice.query(api.wods.getById, { id })).toMatchObject({
		name: "Renamed",
		description: "Heavy day",
	});
	await expect(
		t.withIdentity({ subject: "bob" }).mutation(api.wods.remove, { id }),
	).rejects.toThrow();
	expect(await alice.mutation(api.wods.remove, { id })).toBeNull();
	expect(await alice.query(api.wods.getById, { id })).toBeNull();
});
