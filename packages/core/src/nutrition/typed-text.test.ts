import { describe, expect, test } from "vitest";
import {
	activeTypedName,
	isTypedList,
	parseTypedPart,
	parseTypedText,
	splitTypedText,
	stemFoodWord,
	type TypedFood,
	typedAmount,
} from "./typed-text";

const measure = (m: string) => ({ kind: "measure", measure: m });
const serving = (s: string) => ({ kind: "serving", serving: s });

describe("parseTypedPart", () => {
	test.each([
		["150 g magere kwark", 150, measure("g"), "magere kwark"],
		["150g kwark", 150, measure("g"), "kwark"],
		["1,5 dl melk", 1.5, measure("dl"), "melk"],
		["1.5 l water", 1.5, measure("l"), "water"],
		["0,5 kilo aardappelen", 0.5, measure("kg"), "aardappelen"],
		["½ avocado", 0.5, null, "avocado"],
		["1½ banaan", 1.5, null, "banaan"],
		["1/2 appel", 0.5, null, "appel"],
		["2 eieren", 2, null, "eieren"],
		["3x yoghurt", 3, null, "yoghurt"],
		["twee eieren", 2, null, "eieren"],
		["een appel", 1, null, "appel"],
		["half a banana", 0.5, null, "banana"],
		["2 boterhammen volkorenbrood", 2, serving("boterham"), "volkorenbrood"],
		["2 plakjes kaas", 2, serving("plak"), "kaas"],
		["plak kaas", 1, serving("plak"), "kaas"],
		["1 eetlepel pindakaas", 1, serving("eetlepel"), "pindakaas"],
		["2 el olijfolie", 2, serving("eetlepel"), "olijfolie"],
		["1 schaaltje yoghurt", 1, serving("schaaltje"), "yoghurt"],
		["glas melk", 1, serving("glas"), "melk"],
		["2 slices of bread", 2, serving("plak"), "bread"],
		["1 tbsp peanut butter", 1, serving("eetlepel"), "peanut butter"],
		["3 stuks banaan", 3, serving("stuk"), "banaan"],
		["kwark 150 g", 150, measure("g"), "kwark"],
		["eieren 2", 2, null, "eieren"],
		["200 ml halfvolle melk", 200, measure("ml"), "halfvolle melk"],
	])("%s", (part, quantity, unit, name) => {
		expect(parseTypedPart(part)).toMatchObject({ quantity, unit, name });
	});

	test("keeps a part without an amount as its name", () => {
		expect(parseTypedPart("magere kwark")).toEqual({
			text: "magere kwark",
			quantity: null,
			unit: null,
			name: "magere kwark",
		});
	});

	test("keeps numbers that are part of a name", () => {
		expect(parseTypedPart("7up").quantity).toBeNull();
		expect(parseTypedPart("cola 0.0").quantity).toBeNull();
		expect(parseTypedPart("kaas 48+").quantity).toBeNull();
	});

	test("an English Serving word needs its of", () => {
		expect(parseTypedPart("bar chocolate").quantity).toBeNull();
		expect(parseTypedPart("bar of chocolate")).toMatchObject({
			quantity: 1,
			unit: serving("reep"),
			name: "chocolate",
		});
	});
});

describe("splitTypedText", () => {
	test("keeps a + in a name: Goudse kaas 48+ is one food to search", () => {
		expect(splitTypedText("Goudse kaas 48+")).toEqual(["Goudse kaas 48+"]);
		expect(isTypedList(parseTypedText("Goudse kaas 48+"))).toBe(false);
		expect(activeTypedName("2 eieren, goudse kaas 48+")).toBe(
			"goudse kaas 48+",
		);
	});

	test("splits on commas, en, and and new lines", () => {
		expect(
			splitTypedText("2 eieren, 150 g kwark en een appel\nkoffie & melk"),
		).toEqual(["2 eieren", "150 g kwark", "een appel", "koffie", "melk"]);
		expect(splitTypedText("eggs and toast; tea")).toEqual([
			"eggs",
			"toast",
			"tea",
		]);
	});

	test("keeps a decimal comma", () => {
		expect(splitTypedText("1,5 dl melk, 2 eieren")).toEqual([
			"1,5 dl melk",
			"2 eieren",
		]);
	});

	test("does not split inside a word", () => {
		expect(splitTypedText("bengaalse curry")).toEqual(["bengaalse curry"]);
	});
});

describe("isTypedList", () => {
	test.each([
		["2 eieren, 150 g magere kwark", true],
		["150 g kwark", true],
		["2 eieren", true],
		["kwark", false],
		["magere kwark", false],
		["", false],
		["7up", false],
	])("%s → %s", (text, list) => {
		expect(isTypedList(parseTypedText(text))).toBe(list);
	});
});

describe("activeTypedName", () => {
	test("is the last part without its amount", () => {
		expect(activeTypedName("2 eieren, 150 g kwark, pes")).toBe("pes");
		expect(activeTypedName("2 eieren, 150 g magere kw")).toBe("magere kw");
		expect(activeTypedName("kwark")).toBe("kwark");
	});

	test("is empty right after a separator", () => {
		expect(activeTypedName("2 eieren, ")).toBe("");
		expect(activeTypedName("2 eieren en ")).toBe("");
	});
});

describe("stemFoodWord", () => {
	test.each([
		["eieren", "ei"],
		["eggs", "egg"],
		["bananen", "banan"],
		["banaan", "banan"],
		["plakjes", "plak"],
		["boterhammen", "boterham"],
		["Boterham", "boterham"],
	])("%s → %s", (word, stem) => {
		expect(stemFoodWord(word)).toBe(stem);
	});
});

const egg: TypedFood = {
	baseUnit: "g",
	name: { nl: "Ei (rauw)", en: "Egg (raw)" },
	servings: [{ label: { nl: "Ei", en: "Egg" }, amount: 50 }],
};
const bread: TypedFood = {
	baseUnit: "g",
	name: { nl: "Volkorenbrood", en: "Wholemeal bread" },
	servings: [
		{ label: { nl: "Boterham", en: "Slice" }, amount: 35 },
		{ label: { nl: "Twee boterhammen", en: "Two slices" }, amount: 70 },
	],
};
const milk: TypedFood = {
	baseUnit: "g",
	name: { nl: "Halfvolle melk", en: "Semi-skimmed milk" },
	servings: [
		{ label: { nl: "Glas (200 ml)", en: "Glass (200 ml)" }, amount: 206 },
	],
};
const avocado: TypedFood = {
	baseUnit: "g",
	name: { nl: "Avocado", en: "Avocado" },
	servings: [
		{ label: { nl: "Halve avocado", en: "Half an avocado" }, amount: 100 },
		{ label: { nl: "Avocado", en: "Avocado" }, amount: 200 },
	],
};
const juice: TypedFood = {
	baseUnit: "ml",
	name: { nl: "Sinaasappelsap", en: "Orange juice" },
	servings: [{ label: { nl: "Glas", en: "Glass" }, amount: 200 }],
};
const pesto: TypedFood = {
	baseUnit: "g",
	name: { nl: "Pesto groene", en: "Pesto green" },
};

describe("typedAmount", () => {
	test("a weight in a per-gram food is exact", () => {
		expect(typedAmount(parseTypedPart("150 g kwark"), egg)).toMatchObject({
			amount: 150,
			uncertain: false,
		});
		expect(typedAmount(parseTypedPart("0,2 kg ei"), egg).amount).toBe(200);
	});

	test("a volume converts through a Serving that states both", () => {
		const glass = typedAmount(parseTypedPart("1,5 dl melk"), milk);
		expect(glass.amount).toBeCloseTo(154.5);
		expect(glass.uncertain).toBe(false);
	});

	test("a volume in a per-ml food is exact", () => {
		expect(typedAmount(parseTypedPart("25 cl sap"), juice)).toMatchObject({
			amount: 250,
			uncertain: false,
		});
	});

	test("weight never silently becomes volume", () => {
		const guessed = typedAmount(parseTypedPart("200 g sap"), juice);
		expect(guessed).toMatchObject({ amount: 200, uncertain: true });
		expect(guessed.label.nl).toBe("1 Glas");
	});

	test("a Serving word uses the food's Serving of that name", () => {
		expect(
			typedAmount(parseTypedPart("2 boterhammen volkoren"), bread),
		).toMatchObject({
			amount: 70,
			label: { nl: "2 × Boterham", en: "2 × Slice" },
			uncertain: false,
		});
		expect(typedAmount(parseTypedPart("1 glas melk"), milk).amount).toBe(206);
	});

	test("a bare count is the food's own portion, marked uncertain", () => {
		expect(typedAmount(parseTypedPart("2 eieren"), egg)).toMatchObject({
			amount: 100,
			label: { nl: "2 × Ei" },
			uncertain: true,
		});
		expect(typedAmount(parseTypedPart("½ avocado"), avocado)).toMatchObject({
			amount: 100,
			uncertain: true,
		});
	});

	test("no amount is one default Serving, marked uncertain", () => {
		expect(typedAmount(parseTypedPart("brood"), bread)).toMatchObject({
			amount: 35,
			uncertain: true,
		});
	});

	test("a spoon without a Serving uses the household size, uncertain", () => {
		expect(
			typedAmount(parseTypedPart("1 eetlepel pesto"), pesto),
		).toMatchObject({ amount: 15, uncertain: true });
	});

	test("a food without Servings falls back to 100", () => {
		expect(typedAmount(parseTypedPart("pesto"), pesto)).toMatchObject({
			amount: 100,
			uncertain: true,
		});
	});
});
