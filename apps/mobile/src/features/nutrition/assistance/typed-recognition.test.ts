import { shippedLibrary } from "@foundry/core/shipped-foods";
import { isUncertain, itemNutrients, reviewTotals } from "../nutrition-ai";
import { buildAssistanceFoodCatalog } from "./assistance-foods";
import { matchTypedFood, recogniseTypedText } from "./typed-recognition";

const catalog = buildAssistanceFoodCatalog(shippedLibrary().active, []);

describe("recogniseTypedText", () => {
	it("recognises 2 eieren, 150 g magere kwark with no AI", () => {
		const result = recogniseTypedText(
			"2 eieren, 150 g magere kwark",
			catalog,
			"nl",
		);
		expect(result.list).toBe(true);
		expect(result.unmatched).toEqual([]);
		const [eggs, quark] = result.items;
		expect(eggs?.food?.name.nl).toBe("Ei (rauw)");
		expect(eggs?.amount).toBe(100);
		// No unit: the food's own Serving, marked "~".
		expect(eggs && isUncertain(eggs)).toBe(true);
		expect(quark?.food?.name.nl).toBe("Magere kwark");
		expect(quark?.amount).toBe(150);
		expect(quark && isUncertain(quark)).toBe(false);
		expect(reviewTotals(result.items).energy.amount).toBeGreaterThan(150);
	});

	it("keeps what it cannot match apart, with its text", () => {
		const result = recogniseTypedText("1 plak kaas, 3 xyzzy", catalog, "nl");
		expect(result.items.map((item) => item.food?.name.nl)).toEqual([
			"Kaas 30+",
		]);
		expect(result.items[0]?.amount).toBe(20);
		expect(result.unmatched).toEqual([
			{ key: "unmatched-1", text: "3 xyzzy", name: "xyzzy" },
		]);
	});

	it("reads English", () => {
		const result = recogniseTypedText(
			"2 eggs and 1 tbsp peanut butter",
			catalog,
			"en",
		);
		expect(result.items.map((item) => item.food?.name.en)).toEqual([
			"Egg (raw)",
			"Peanut butter",
		]);
		expect(result.items[1]?.amount).toBe(20);
	});

	it("converts a volume through the food's glass", () => {
		const [milk] = recogniseTypedText(
			"2 dl halfvolle melk",
			catalog,
			"nl",
		).items;
		expect(milk?.food?.name.nl).toBe("Halfvolle melk");
		expect(milk?.amount).toBeCloseTo(206);
		expect(milk && itemNutrients(milk)?.energy.kind).toBe("value");
	});

	it("is not a list for one plain food", () => {
		expect(recogniseTypedText("kwark", catalog, "nl").list).toBe(false);
	});
});

describe("matchTypedFood", () => {
	it("needs every typed word in the food's name", () => {
		expect(matchTypedFood("ei", catalog, "nl")?.name.nl).toBe("Ei (rauw)");
		expect(matchTypedFood("melk", catalog, "nl")?.name.nl).not.toBe(
			"Melkchocolade",
		);
		expect(matchTypedFood("volkorenbrood", catalog, "nl")?.name.nl).toBe(
			"Volkorenbrood",
		);
		expect(matchTypedFood("xyzzy", catalog, "nl")).toBeUndefined();
	});
});
