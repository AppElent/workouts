import { describe, expect, it } from "vitest";
import {
	type NextLoadSession,
	type NextLoadSet,
	suggestedSetAt,
	suggestNextLoad,
} from "./nextLoad";

const set = (
	weight: number,
	reps: number,
	extra: Partial<NextLoadSet> = {},
): NextLoadSet => ({ weight, reps, unit: "kg", setType: "working", ...extra });
const session = (
	sets: NextLoadSet[],
	targetReps?: number[],
): NextLoadSession => ({ sets, targetReps });
const barbell = { timed: false, bodyweight: false, stepKg: 2.5 };

describe("suggestNextLoad", () => {
	it.each([
		[5, "hold"],
		[8, "increase"],
	] as const)(
		"checks the second set of a 5/8 plan at %i reps",
		(actual, kind) => {
			const last = session(
				[
					set(60, 5, { rpe: 8 }),
					set(40, 3, { setType: "drop" }),
					set(60, actual, { rpe: 8 }),
				],
				[5, 8],
			);
			expect(suggestNextLoad({ ...barbell, last })?.kind).toBe(kind);
		},
	);
	it("returns null without a previous working set", () => {
		expect(suggestNextLoad({ ...barbell, last: null })).toBeNull();
		expect(
			suggestNextLoad({
				...barbell,
				last: session([set(20, 8, { setType: "warmup" })]),
			}),
		).toBeNull();
	});

	it("adds the kg increment when every working set hit its reps at RPE 8 or below", () => {
		const result = suggestNextLoad({
			...barbell,
			last: session(
				[
					set(20, 8, { setType: "warmup" }),
					set(60, 5, { rpe: 7 }),
					set(60, 5, { rpe: 8 }),
					set(60, 5, { rpe: 8 }),
				],
				[5, 5, 5],
			),
		});
		expect(result).toEqual({
			kind: "increase",
			unit: "kg",
			sets: [
				{ weight: 62.5, reps: 5 },
				{ weight: 62.5, reps: 5 },
				{ weight: 62.5, reps: 5 },
			],
		});
	});

	it("uses the exercise's own increment", () => {
		const result = suggestNextLoad({
			...barbell,
			stepKg: 1,
			last: session([set(12, 10), set(12, 10)]),
		});
		expect(result?.sets.map((s) => s.weight)).toEqual([13, 13]);
	});

	it("steps pounds by 5 lb and keeps the unit last time used", () => {
		const result = suggestNextLoad({
			...barbell,
			last: session([
				set(135, 5, { unit: "lbs" }),
				set(135, 5, { unit: "lbs" }),
			]),
		});
		expect(result).toEqual({
			kind: "increase",
			unit: "lbs",
			sets: [
				{ weight: 140, reps: 5 },
				{ weight: 140, reps: 5 },
			],
		});
	});

	it("judges on reps alone when RPE is missing", () => {
		const result = suggestNextLoad({
			...barbell,
			last: session([set(60, 5), set(60, 5, { rpe: null })], [5, 5]),
		});
		expect(result?.kind).toBe("increase");
	});

	it("holds when a set hit its reps but above RPE 8", () => {
		const result = suggestNextLoad({
			...barbell,
			last: session([set(60, 5, { rpe: 8 }), set(60, 5, { rpe: 9 })], [5, 5]),
		});
		expect(result).toEqual({
			kind: "hold",
			unit: "kg",
			sets: [
				{ weight: 60, reps: 5 },
				{ weight: 60, reps: 5 },
			],
		});
	});

	it("holds after a miss against the plan", () => {
		const result = suggestNextLoad({
			...barbell,
			last: session([set(60, 5), set(60, 5), set(60, 4)], [5, 5, 5]),
		});
		expect(result?.kind).toBe("hold");
		expect(result?.sets.map((s) => s.weight)).toEqual([60, 60, 60]);
	});

	it("judges against the first working set without a plan", () => {
		expect(
			suggestNextLoad({ ...barbell, last: session([set(60, 8), set(60, 6)]) })
				?.kind,
		).toBe("hold");
		expect(
			suggestNextLoad({ ...barbell, last: session([set(60, 8), set(60, 8)]) })
				?.kind,
		).toBe("increase");
	});

	it("leaves drop and failure sets out, so no working set gets their target", () => {
		const result = suggestNextLoad({
			...barbell,
			last: session(
				[
					set(60, 5),
					set(40, 3, { setType: "failure" }),
					set(60, 5),
					set(40, 10, { setType: "drop" }),
				],
				[5, 5, 5],
			),
		});
		expect(result?.kind).toBe("increase");
		expect(result?.sets).toEqual([
			{ weight: 62.5, reps: 5 },
			{ weight: 62.5, reps: 5 },
		]);
	});

	it("keeps the planned reps after a miss, also after a set without reps", () => {
		const result = suggestNextLoad({
			...barbell,
			last: session([set(60, 7), set(60, 0)], [5, 5]),
		});
		expect(result).toEqual({
			kind: "hold",
			unit: "kg",
			sets: [
				{ weight: 60, reps: 5 },
				{ weight: 60, reps: 5 },
			],
		});
		// Without a plan: the session's first working set.
		expect(
			suggestNextLoad({ ...barbell, last: session([set(60, 8), set(60, 0)]) })
				?.sets,
		).toEqual([
			{ weight: 60, reps: 8 },
			{ weight: 60, reps: 8 },
		]);
	});

	it("keeps the planned reps after beating them, and the reached ones without a plan", () => {
		const beaten = suggestNextLoad({
			...barbell,
			last: session([set(60, 10), set(60, 9), set(60, 8)], [8, 8, 8]),
		});
		expect(beaten?.kind).toBe("increase");
		expect(beaten?.sets.map(({ reps }) => reps)).toEqual([8, 8, 8]);
		expect(
			suggestNextLoad({
				...barbell,
				last: session([set(60, 10), set(60, 10)]),
			})?.sets,
		).toEqual([
			{ weight: 62.5, reps: 10 },
			{ weight: 62.5, reps: 10 },
		]);
	});

	it("grows a hold or an unloaded bodyweight set from the count reached", () => {
		expect(
			suggestNextLoad({
				timed: true,
				bodyweight: true,
				stepKg: 2.5,
				last: session([set(0, 45)], [30]),
			})?.sets,
		).toEqual([{ weight: 0, reps: 50 }]);
		expect(
			suggestNextLoad({
				timed: false,
				bodyweight: true,
				stepKg: 2.5,
				last: session([set(0, 12)], [8]),
			})?.sets,
		).toEqual([{ weight: 0, reps: 13 }]);
		// A hold for RPE keeps the plan, also for a count.
		expect(
			suggestNextLoad({
				timed: true,
				bodyweight: true,
				stepKg: 2.5,
				last: session([set(0, 45, { rpe: 9 })], [30]),
			}),
		).toEqual({ kind: "hold", unit: "kg", sets: [{ weight: 0, reps: 30 }] });
		expect(
			suggestNextLoad({
				timed: false,
				bodyweight: true,
				stepKg: 2.5,
				last: session([set(0, 12, { rpe: 9 })], [8]),
			})?.sets,
		).toEqual([{ weight: 0, reps: 8 }]);
	});

	it("never judges drop or failure sets, also when a session had nothing else", () => {
		expect(
			suggestNextLoad({
				...barbell,
				last: session([
					set(40, 12, { setType: "drop" }),
					set(40, 3, { setType: "failure" }),
				]),
			}),
		).toBeNull();
		// Targets follow working-set positions: the drop set takes none.
		expect(
			suggestNextLoad({
				...barbell,
				last: session(
					[set(60, 5), set(40, 8, { setType: "drop" }), set(60, 5)],
					[5, 8],
				),
			})?.kind,
		).toBe("hold");
	});

	it("never takes a set without reps for a hit, nor plans zero reps", () => {
		expect(
			suggestNextLoad({ ...barbell, last: session([set(60, 0)]) }),
		).toBeNull();
		expect(
			suggestNextLoad({ ...barbell, last: session([set(60, 0)], [5]) }),
		).toEqual({ kind: "hold", unit: "kg", sets: [{ weight: 60, reps: 5 }] });
	});

	it("resets 10% after two sessions in a row that missed at the same load", () => {
		const missedAt60 = session([set(60, 5), set(60, 3)], [5, 5]);
		const result = suggestNextLoad({
			...barbell,
			last: missedAt60,
			before: missedAt60,
		});
		expect(result).toEqual({
			kind: "reset",
			unit: "kg",
			sets: [
				{ weight: 55, reps: 5 },
				{ weight: 55, reps: 5 },
			],
		});
	});

	it("rounds a reset to the increment and always lowers the load", () => {
		const missedAt100 = session([set(100, 4)], [5]);
		expect(
			suggestNextLoad({ ...barbell, last: missedAt100, before: missedAt100 })
				?.sets[0]?.weight,
		).toBe(90);
		const missedAt20 = session([set(20, 4)], [5]);
		expect(
			suggestNextLoad({
				...barbell,
				stepKg: 5,
				last: missedAt20,
				before: missedAt20,
			})?.sets[0]?.weight,
		).toBe(15);
	});

	it("resets in pounds, rounded to 5 lb", () => {
		const missed = session([set(225, 3, { unit: "lbs" })], [5]);
		expect(
			suggestNextLoad({ ...barbell, last: missed, before: missed })?.sets[0]
				?.weight,
		).toBe(205);
	});

	it("only holds when the two misses were at different loads", () => {
		const result = suggestNextLoad({
			...barbell,
			last: session([set(60, 3)], [5]),
			before: session([set(57.5, 3)], [5]),
		});
		expect(result?.kind).toBe("hold");
	});

	it("compares the loads that were missed, not the top loads", () => {
		const backOff = (load: number) =>
			session([set(100, 5), set(load, 3)], [5, 5]);
		expect(
			suggestNextLoad({ ...barbell, last: backOff(90), before: backOff(80) })
				?.kind,
		).toBe("hold");
		expect(
			suggestNextLoad({ ...barbell, last: backOff(80), before: backOff(80) })
				?.kind,
		).toBe("reset");
	});

	it("only holds when the session before did not miss", () => {
		const result = suggestNextLoad({
			...barbell,
			last: session([set(60, 3)], [5]),
			before: session([set(60, 5)], [5]),
		});
		expect(result?.kind).toBe("hold");
	});

	it("compares the two loads across units", () => {
		const result = suggestNextLoad({
			...barbell,
			last: session([set(100, 3, { unit: "lbs" })], [5]),
			before: session([set(100 * 0.45359237, 3)], [5]),
		});
		expect(result?.kind).toBe("reset");
	});

	describe("bodyweight exercises", () => {
		const bodyweight = { timed: false, bodyweight: true, stepKg: 2.5 };

		it("adds a rep only to the unloaded set in a mixed session", () => {
			const last = session([set(0, 7), set(10, 5)], [5, 5]);
			expect(suggestNextLoad({ ...bodyweight, last })?.sets).toEqual([
				{ weight: 0, reps: 8 },
				{ weight: 12.5, reps: 5 },
			]);
		});

		it("adds a rep without added load", () => {
			const result = suggestNextLoad({
				...bodyweight,
				last: session([set(0, 8), set(0, 8)], [8, 8]),
			});
			expect(result).toEqual({
				kind: "increase",
				unit: "kg",
				sets: [
					{ weight: 0, reps: 9 },
					{ weight: 0, reps: 9 },
				],
			});
		});

		it("adds the increment to added load", () => {
			const result = suggestNextLoad({
				...bodyweight,
				last: session([set(10, 6)], [6]),
			});
			expect(result?.sets).toEqual([{ weight: 12.5, reps: 6 }]);
		});

		it("holds instead of resetting without added load", () => {
			const missed = session([set(0, 6)], [8]);
			const result = suggestNextLoad({
				...bodyweight,
				last: missed,
				before: missed,
			});
			expect(result?.kind).toBe("hold");
			expect(result?.sets).toEqual([{ weight: 0, reps: 8 }]);
		});

		it("resets added load after two misses", () => {
			const missed = session([set(20, 4)], [6]);
			expect(
				suggestNextLoad({ ...bodyweight, last: missed, before: missed }),
			).toEqual({
				kind: "reset",
				unit: "kg",
				sets: [{ weight: 17.5, reps: 6 }],
			});
		});
	});

	describe("timed holds", () => {
		const hold = { timed: true, bodyweight: true, stepKg: 2.5 };

		it("adds 5 seconds when every hold reached its time", () => {
			const result = suggestNextLoad({
				...hold,
				last: session([set(0, 45), set(0, 45)], [45, 45]),
			});
			expect(result).toEqual({
				kind: "increase",
				unit: "kg",
				sets: [
					{ weight: 0, reps: 50 },
					{ weight: 0, reps: 50 },
				],
			});
		});

		it("keeps added weight on a weighted hold", () => {
			const result = suggestNextLoad({
				...hold,
				last: session([set(10, 30)], [30]),
			});
			expect(result?.sets).toEqual([{ weight: 10, reps: 35 }]);
		});

		it("holds the time after a short hold", () => {
			const result = suggestNextLoad({
				...hold,
				last: session([set(0, 40)], [45]),
			});
			expect(result).toEqual({
				kind: "hold",
				unit: "kg",
				sets: [{ weight: 0, reps: 45 }],
			});
		});

		it("takes 10% off the planned seconds, in fives, after two short holds", () => {
			const missed = session([set(0, 50)], [60]);
			expect(
				suggestNextLoad({ ...hold, last: missed, before: missed })?.sets,
			).toEqual([{ weight: 0, reps: 55 }]);
		});
	});
});

describe("suggestedSetAt", () => {
	it("repeats the last position for extra planned sets", () => {
		const suggestion = suggestNextLoad({
			...barbell,
			last: session([set(60, 5), set(50, 8)]),
		});
		if (!suggestion) throw new Error("expected a suggestion");
		expect(suggestedSetAt(suggestion, 0)).toEqual({ weight: 62.5, reps: 5 });
		expect(suggestedSetAt(suggestion, 4)).toEqual({ weight: 52.5, reps: 8 });
	});
});
