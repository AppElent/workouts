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

it.each(["load", "emom"] as const)("keeps raw %s tick values", (type) => {
	expect(wodRankTickFormatter(type)(100)).toBe("100");
});

it("shows the formatted score in the tooltip", () => {
	expect(wodTooltipValue({ payload: { rank: -363, score: "6:03" } })).toBe(
		"6:03",
	);
});
