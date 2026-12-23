import { describe, expect, it } from "vitest";
import { exerciseTrend } from "./exerciseTrend";

const barbell = { equipment: "barbell" as const };
const set = (
	sessionId: string,
	sessionDate: number,
	weight: number,
	reps: number,
) => ({
	sessionId,
	sessionDate,
	weight,
	reps,
	unit: "kg" as const,
	performanceVerified: true,
	setType: "working" as const,
	sessionStatus: "completed" as const,
});

describe("exerciseTrend", () => {
	it("shows a pound record in kilos (APP-2068)", () => {
		expect(
			exerciseTrend(
				[{ date: 1, value: 225, unit: "lbs", source: "actual" }],
				[],
				barbell,
			),
		).toEqual([{ date: 1, record: 102.1, source: "actual" }]);
	});

	it("adds each session's best estimate, without a new record (APP-2068)", () => {
		expect(
			exerciseTrend(
				[{ date: 1, value: 110, unit: "kg", source: "calculated" }],
				[set("a", 1, 100, 3), set("b", 2, 100, 5), set("b", 2, 90, 8)],
				barbell,
			),
		).toEqual([
			// A record and a session at one instant share a point.
			{ date: 1, record: 110, source: "calculated", session: 110 },
			{ date: 2, session: 116.7 },
		]);
	});

	it("leaves out active and cancelled sessions, as the overview does (APP-2068)", () => {
		expect(
			exerciseTrend(
				[],
				[
					set("a", 1, 100, 5),
					{ ...set("b", 2, 105, 5), sessionStatus: "cancelled" as const },
					{ ...set("c", 3, 110, 5), sessionStatus: "active" as const },
				],
				barbell,
			),
		).toEqual([{ date: 1, session: 116.7 }]);
	});
});
