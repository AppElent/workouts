import { describe, expect, it } from "vitest";
import { MESSAGES } from "#/lib/i18n";
import { activeTrainPage, inSection } from "./navItems";

describe("navigation", () => {
	it("matches a section and the pages below it, not lookalikes", () => {
		expect(inSection("/train", "/train")).toBe(true);
		expect(inSection("/train/history", "/train")).toBe(true);
		expect(inSection("/trainers", "/train")).toBe(false);
	});

	it("selects the Train page a path belongs to", () => {
		expect(activeTrainPage("/train")).toBe("/train");
		expect(activeTrainPage("/log/abc")).toBe("/train");
		expect(activeTrainPage("/train/history")).toBe("/train/history");
		expect(activeTrainPage("/routines")).toBe("/routines");
		expect(activeTrainPage("/wods/123")).toBe("/wods");
		expect(activeTrainPage("/progress")).toBeUndefined();
	});

	it("keeps every bottom-bar label within 64 px at 320 px wide", () => {
		// 11 px medium text averages about 6 px a character.
		for (const messages of Object.values(MESSAGES))
			for (const key of [
				"home",
				"train",
				"exercises",
				"progress",
				"profile",
			] as const)
				expect(messages.nav[key].shortLabel.length * 6).toBeLessThanOrEqual(64);
	});
});
