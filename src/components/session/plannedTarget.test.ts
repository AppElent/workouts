import { remainingPlan } from "@foundry/core";
import { expect, it } from "vitest";
import { plannedTarget } from "./plannedTarget";

it("keeps a planned target separate from repeated or edited actuals", () => {
	const [next] = remainingPlan(
		[{ reps: 5 }, { reps: 8 }],
		[
			{ setType: "working", plannedReps: 5 },
			{ setType: "working" },
			{ setType: "drop" },
		],
	);
	for (const type of ["working", "drop", "failure"] as const) {
		expect(plannedTarget(next, type, true)).toEqual({});
		expect(plannedTarget(next, type, false)).toEqual({ plannedReps: 8 });
	}
	expect(plannedTarget(next, "warmup", false)).toEqual({});
	expect(plannedTarget(undefined, "working", false)).toEqual({});
});
