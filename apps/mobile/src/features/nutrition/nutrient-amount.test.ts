import {
	formatNutrientAmount,
	formatNutrientAverage,
	formatNutrientTotal,
} from "./nutrient-amount";

describe("nutrient amounts", () => {
	it("round per nutrient and use the language's digits", () => {
		expect(formatNutrientAmount("protein", 72.46, "nl", { unit: true })).toBe(
			"72,5 g",
		);
		expect(formatNutrientAmount("salt", 1.234, "en")).toBe("1.23");
		expect(formatNutrientAmount("energy", 2299.6, "en", { unit: true })).toBe(
			"2,300 kcal",
		);
	});

	it("mark totals that miss entries or include estimates", () => {
		expect(
			formatNutrientTotal(
				"fat",
				{ amount: 10, incomplete: true, qualified: false },
				"en",
			),
		).toBe("≥ 10");
		expect(
			formatNutrientTotal(
				"fat",
				{ amount: 10, incomplete: false, qualified: true },
				"en",
			),
		).toBe("~ 10");
	});
});

describe("formatNutrientAverage", () => {
	it('marks an average that includes an estimate with "~"', () => {
		expect(
			formatNutrientAverage("energy", { value: 698.4, qualified: true }, "en"),
		).toBe("~ 698");
		expect(
			formatNutrientAverage(
				"energy",
				{ value: 1698.4, qualified: true },
				"nl",
				{ unit: true },
			),
		).toBe("~ 1.698 kcal");
	});
	it("leaves an average of measured days unmarked", () => {
		expect(
			formatNutrientAverage(
				"energy",
				{ value: 1698.4, qualified: false },
				"en",
			),
		).toBe("1,698");
	});
});
