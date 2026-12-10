/// <reference types="vite/client" />
import { suggestNextLoad } from "@foundry/core";
import { SHIPPED_EXERCISES } from "@foundry/core/exercises";
import { convexTest } from "convex-test";
import { expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");
type S = [reps: number, type: "working" | "drop" | "failure", weight?: number];
async function run(plan: number[] | null, ...logs: S[][]) {
	const t = convexTest(schema, modules);
	const alice = t.withIdentity({ subject: "alice" });
	const exerciseId = SHIPPED_EXERCISES[0]._id;
	const ids = [];
	for (const [n, sets] of [...logs, []].entries()) {
		const id = await t.run((ctx) =>
			ctx.db.insert("workoutSessions", {
				userId: "alice",
				status: "completed",
				startTime: n,
				date: n,
				...(plan
					? {
							exercises: [
								{
									exerciseId,
									plannedSets: plan.map((reps) => ({
										reps,
										weight: 60,
										unit: "kg" as const,
										percentOfOneRepMax: null,
									})),
								},
							],
						}
					: {}),
			}),
		);
		ids.push(id);
		for (const [i, [reps, setType, weight = 60]] of sets.entries())
			await t.run((ctx) =>
				ctx.db.insert("sets", {
					userId: "alice",
					sessionId: id,
					exerciseId,
					setNumber: i + 1,
					reps,
					weight,
					unit: "kg",
					setType,
					loggedAt: n * 100 + i,
				}),
			);
	}
	const h = await alice.query(api.sets.suggestionHistory, {
		exerciseId,
		sessionId: ids[ids.length - 1],
	});
	const out = suggestNextLoad({
		last: h.sessions[0] ?? null,
		before: h.sessions[1] ?? null,
		timed: false,
		bodyweight: false,
		stepKg: 2.5,
	});
	console.log(
		JSON.stringify({
			plan,
			logs,
			targets: h.sessions.map((s) => s.targetReps),
			out,
		}),
	);
	return out;
}
it("control: plan 5/8/3, logged 5,5 -> hold", async () => {
	expect(
		(
			await run(
				[5, 8, 3],
				[
					[5, "working"],
					[5, "working"],
				],
			)
		)?.kind,
	).toBe("hold");
});
it("finding 1: extra drop set between -> should still hold", async () => {
	expect(
		(
			await run(
				[5, 8, 3],
				[
					[5, "working"],
					[8, "drop", 40],
					[5, "working"],
				],
			)
		)?.kind,
	).toBe("hold");
});
it("finding 1, equal reps plan 5/5/5", async () => {
	expect(
		(
			await run(
				[5, 5, 5],
				[
					[5, "working"],
					[8, "drop", 40],
					[4, "working"],
					[5, "working"],
				],
			)
		)?.kind,
	).toBe("hold");
});
it("finding 2: lone drop set -> should not suggest an increase", async () => {
	expect(await run(null, [[12, "drop", 40]])).toBe(null);
});
it("finding 2: drop-only session hides the working session before it", async () => {
	const out = await run([5], [[5, "working"]], [[12, "drop", 40]]);
	expect(out?.sets[0]?.weight).toBe(62.5);
});
it("decision: after a miss the planned reps stay", async () => {
	expect((await run([5], [[1, "working"]]))?.sets).toEqual([
		{ weight: 60, reps: 5 },
	]);
});
it("drop set in place of the second planned set, plan 5/3/8 -> should hold", async () => {
	expect(
		(
			await run(
				[5, 3, 8],
				[
					[5, "working"],
					[8, "drop", 40],
					[5, "working"],
				],
			)
		)?.kind,
	).toBe("hold");
});
it("Opus note: plan 8/8/8 reached 10/9/8 -> which reps are suggested?", async () => {
	expect(
		(
			await run(
				[8, 8, 8],
				[
					[10, "working"],
					[9, "working"],
					[8, "working"],
				],
			)
		)?.sets.map((x) => x.reps),
	).toEqual([8, 8, 8]);
});
