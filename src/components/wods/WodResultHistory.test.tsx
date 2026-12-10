import { scoreRank } from "@foundry/core";
import { expect, it } from "vitest";
import { wodRankTickFormatter, wodTooltipValue } from "./WodResultHistory";

// APP-1356: For Time ranks are negative seconds and read as "-363" on the axis.
it("labels For Time ranks as clock times", () => {
	const format = wodRankTickFormatter("forTime");
	expect(format(-363)).toBe("6:03");
	expect(format(-360)).toBe("6:00");
	expect(format(-600)).toBe("10:00");
	expect(format(scoreRank("forTime", { timeSeconds: 480 }))).toBe("8:00");
});

it("labels capped For Time ranks as capped reps, never as a time", () => {
	const format = wodRankTickFormatter("forTime");
	const capped = (reps: number) =>
		scoreRank("forTime", { timeCapped: true, reps });
	expect(format(capped(0))).toBe("CAP+0");
	expect(format(capped(12))).toBe("CAP+12");
	// Ticks that stand for no score: between two reps, below zero reps, and in
	// the gap between capped results and finished times.
	for (const rank of [
		capped(12) + 0.5,
		capped(0) - 1,
		-750_000_000,
		-500_000_000,
		-250_000_000,
	]) {
		expect(format(rank)).toBe("");
	}
});

it.each(["load", "emom"] as const)("keeps raw %s tick values", (type) => {
	expect(wodRankTickFormatter(type)(100)).toBe("100");
});

it("shows the formatted score in the tooltip", () => {
	expect(wodTooltipValue({ payload: { rank: -363, score: "6:03" } })).toBe(
		"6:03",
	);
});
