import type { GoalBounds, Locale, NutrientTotal } from "@foundry/core";
import { DICTIONARIES } from "../../../i18n/dictionaries";
import { lightColors as colors } from "../../../theme/palette";
import { outcome } from "./goal-presentation";

function total(amount: number, qualified: boolean): NutrientTotal {
	return {
		amount,
		entryCount: 1,
		valueCount: 1,
		traceCount: 0,
		absentCount: 0,
		incomplete: false,
		qualified,
	};
}

const protein = (min?: number, max?: number): GoalBounds =>
	({ nutrient: "protein", min, max }) as GoalBounds;
const energy = (min?: number, max?: number): GoalBounds =>
	({ nutrient: "energy", min, max }) as GoalBounds;

function label(locale: Locale, group: GoalBounds, value: NutrientTotal) {
	return outcome(colors, { t: DICTIONARIES[locale], locale }, group, value);
}

describe("goal outcome with an estimated total", () => {
	it.each([
		[
			"below a minimum",
			protein(120),
			100,
			"~ 20 g to minimum",
			"Nog ~ 20 g tot minimum",
			colors.accent,
		],
		[
			"below a range",
			protein(60, 80),
			45,
			"~ 15 g to range",
			"Nog ~ 15 g tot bereik",
			colors.accent,
		],
		[
			"under a maximum",
			energy(undefined, 2000),
			1700,
			"~ 300 kcal remaining",
			"Nog ~ 300 kcal",
			colors.accent,
		],
		[
			"over a maximum",
			energy(undefined, 2000),
			2250,
			"~ 250 kcal over",
			"~ 250 kcal erboven",
			colors.danger,
		],
		[
			"at a minimum",
			protein(120),
			130,
			"Minimum met",
			"Minimum gehaald",
			colors.success,
		],
		[
			"within a range",
			protein(60, 80),
			70,
			"Within range",
			"Binnen bereik",
			colors.success,
		],
		[
			"at a maximum",
			energy(undefined, 2000),
			2000,
			"At maximum",
			"Op maximum",
			colors.accent,
		],
	] as const)(
		"%s keeps its label and marks the amount",
		(_, group, amount, en, nl, color) => {
			expect(label("en", group, total(amount, true))).toEqual({
				label: en,
				color,
			});
			expect(label("nl", group, total(amount, true))).toEqual({
				label: nl,
				color,
			});
		},
	);

	it("shows an exact total without the marker", () => {
		expect(label("en", protein(120), total(100, false)).label).toBe(
			"20 g to minimum",
		);
		expect(label("nl", energy(undefined, 2000), total(2250, false)).label).toBe(
			"250 kcal erboven",
		);
	});

	it("never says Approximate", () => {
		for (const locale of ["en", "nl"] as const)
			for (const [group, amount] of [
				[protein(120), 100],
				[protein(120), 130],
				[energy(undefined, 2000), 2000],
			] as const)
				expect(label(locale, group, total(amount, true)).label).not.toMatch(
					/Approximate|Bij benadering/,
				);
	});
});
