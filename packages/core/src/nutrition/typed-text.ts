/**
 * Typed food text read on the phone, before any AI (APP-626,
 * `designs/nutrition/typed-lines_final.md`): "2 eieren, 150 g magere kwark"
 * is two parts, each with an amount, a unit and a name.
 *
 * The grammar is copied from Gather's grocery parser
 * (AppElent/gather `packages/core/src/groceries/parse.ts`, 27 Nov 2026):
 * leading and trailing amounts, "3x", decimal commas and fractions. The unit
 * table is Foundry's own: weight, volume and Servings, not packaging.
 */

import { normaliseForSearch } from "./search-text";

export const TYPED_MEASURES = ["g", "kg", "ml", "cl", "dl", "l"] as const;
export type TypedMeasure = (typeof TYPED_MEASURES)[number];

/**
 * Serving words: matched against a food's own Servings by their noun
 * ("Boterham", "Plak", "Schaaltje"). `stuk` is one of the food itself.
 */
export const TYPED_SERVINGS = [
	"stuk",
	"boterham",
	"plak",
	"schaaltje",
	"bakje",
	"eetlepel",
	"theelepel",
	"glas",
	"beker",
	"kop",
	"portie",
	"blikje",
	"reep",
] as const;
export type TypedServing = (typeof TYPED_SERVINGS)[number];

export type TypedUnit =
	| { readonly kind: "measure"; readonly measure: TypedMeasure }
	| { readonly kind: "serving"; readonly serving: TypedServing };

export interface TypedPart {
	/** The part as typed, trimmed. */
	readonly text: string;
	/** Null when the part names no amount. */
	readonly quantity: number | null;
	readonly unit: TypedUnit | null;
	/** The part without its amount and unit. */
	readonly name: string;
}

const MEASURE_WORDS: Record<TypedMeasure, readonly string[]> = {
	g: ["g", "gr", "gram", "grams", "gramm"],
	kg: ["kg", "kilo", "kilos", "kilo's", "kilogram"],
	ml: ["ml", "milliliter", "millilitre"],
	cl: ["cl", "centiliter"],
	dl: ["dl", "deciliter"],
	l: ["l", "liter", "liters", "litre", "litres", "ltr"],
};

/** Every spelling, Dutch and English, singular, plural and diminutive. */
export const SERVING_WORDS: Record<TypedServing, readonly string[]> = {
	stuk: ["stuk", "stuks", "st", "stk", "piece", "pieces", "pc", "pcs"],
	boterham: [
		"boterham",
		"boterhammen",
		"snee",
		"sneetje",
		"sneetjes",
		"sneden",
	],
	plak: ["plak", "plakken", "plakje", "plakjes", "slice", "slices"],
	schaaltje: ["schaaltje", "schaaltjes", "schaal", "schalen", "bowl", "bowls"],
	bakje: ["bakje", "bakjes", "tub", "tubs"],
	eetlepel: [
		"eetlepel",
		"eetlepels",
		"el",
		"tbsp",
		"tablespoon",
		"tablespoons",
	],
	theelepel: ["theelepel", "theelepels", "tl", "tsp", "teaspoon", "teaspoons"],
	glas: ["glas", "glazen", "glaasje", "glaasjes", "glass", "glasses"],
	beker: ["beker", "bekers", "mok", "mokken", "mug", "mugs"],
	kop: ["kop", "koppen", "kopje", "kopjes", "cup", "cups"],
	portie: ["portie", "porties", "portion", "portions", "serving", "servings"],
	blikje: ["blik", "blikje", "blikjes", "can", "cans", "tin"],
	reep: ["reep", "repen", "reepje", "reepjes", "bar", "bars"],
};

const UNIT_BY_WORD = new Map<string, TypedUnit>([
	...Object.entries(MEASURE_WORDS).flatMap(([measure, words]) =>
		words.map(
			(word) =>
				[word, { kind: "measure", measure: measure as TypedMeasure }] as const,
		),
	),
	...Object.entries(SERVING_WORDS).flatMap(([serving, words]) =>
		words.map(
			(word) =>
				[word, { kind: "serving", serving: serving as TypedServing }] as const,
		),
	),
]);

/** A number after these words is part of the name: "Kwark 0%", "Cola zero". */
const NOT_AN_AMOUNT_BEFORE = new Set(["maat", "size", "type", "nr", "no"]);

const FRACTIONS: Record<string, number> = {
	"½": 0.5,
	"¼": 0.25,
	"¾": 0.75,
	"⅓": 1 / 3,
	"⅔": 2 / 3,
};

/** "een ei", "an apple", "half a banana": words for a count. */
const NUMBER_WORDS: Record<string, number> = {
	een: 1,
	één: 1,
	twee: 2,
	drie: 3,
	vier: 4,
	vijf: 5,
	zes: 6,
	half: 0.5,
	halve: 0.5,
	a: 1,
	an: 1,
	one: 1,
	two: 2,
	three: 3,
	four: 4,
	five: 5,
	six: 6,
};

const NUMBER = String.raw`(?:\d+(?:[.,]\d+)?\s*[½¼¾⅓⅔]?|[½¼¾⅓⅔]|\d+\/\d+)`;

function toNumber(text: string): number | null {
	const compact = text.replace(/\s+/g, "");
	const fraction = /^(\d+)\/(\d+)$/.exec(compact);
	if (fraction) {
		const denominator = Number(fraction[2]);
		return denominator === 0 ? null : Number(fraction[1]) / denominator;
	}
	const glyph = /^(\d*)([½¼¾⅓⅔])$/.exec(compact);
	if (glyph)
		return Number(glyph[1] || 0) + (FRACTIONS[glyph[2] as string] ?? 0);
	const value = Number(compact.replace(",", "."));
	return Number.isFinite(value) ? value : null;
}

function unitOf(word: string): TypedUnit | null {
	return UNIT_BY_WORD.get(word.toLowerCase().replace(/\.$/, "")) ?? null;
}

/** Drop a leading "of" ("2 slices of bread") or "van" ("2 plakjes van de kaas"). */
function trimOf(name: string): string {
	return name
		.replace(/^(?:of|van)\s+/i, "")
		.replace(/^(?:de|het|the)\s+/i, "")
		.trim();
}

function result(
	text: string,
	quantity: number | null,
	unit: TypedUnit | null,
	name: string,
): TypedPart | null {
	if (quantity !== null && !(quantity > 0)) return null;
	const trimmed = trimOf(name);
	if (!trimmed) return null;
	return { text, quantity, unit, name: trimmed };
}

/**
 * One part into amount, unit and name. A part it cannot read keeps the whole
 * text as the name, so nothing typed is lost.
 */
export function parseTypedPart(part: string): TypedPart {
	const text = part.replace(/\s+/g, " ").trim();
	const words = wordNumber(text);
	return (
		leading(text, words) ??
		trailing(text) ?? { text, quantity: null, unit: null, name: text }
	);
}

/** "twee eieren" reads as "2 eieren"; "half a banana" as "0.5 banana". */
function wordNumber(text: string): string {
	const half = /^half\s+(?:a|an)\s+(.+)$/i.exec(text);
	if (half) return `0.5 ${half[1]}`;
	const first = /^(\S+)\s+(.+)$/.exec(text);
	const value = first
		? NUMBER_WORDS[(first[1] as string).toLowerCase()]
		: undefined;
	return first && value !== undefined ? `${value} ${first[2]}` : text;
}

function leading(original: string, text: string): TypedPart | null {
	// "3x yoghurt", "2 x kaas"
	const times = new RegExp(String.raw`^(${NUMBER})\s*x\s+(.+)$`, "i").exec(
		text,
	);
	if (times)
		return result(
			original,
			toNumber(times[1] as string),
			null,
			times[2] as string,
		);

	// "150g kwark", "2 plakjes kaas", "1,5 dl melk", "½ eetlepel olie"
	const withUnit = new RegExp(
		String.raw`^(${NUMBER})\s*([\p{L}']+\.?)\s+(.+)$`,
		"u",
	).exec(text);
	if (withUnit) {
		const unit = unitOf(withUnit[2] as string);
		if (unit)
			return result(
				original,
				toNumber(withUnit[1] as string),
				unit,
				withUnit[3] as string,
			);
	}

	// "2 eieren", "½ avocado"; the number stands alone, so "7up" stays a name.
	const bare = new RegExp(String.raw`^(${NUMBER})\s+(.+)$`).exec(text);
	if (bare)
		return result(
			original,
			toNumber(bare[1] as string),
			null,
			bare[2] as string,
		);

	// "plak kaas", "glas melk": a Serving without a number is one of it.
	const serving = /^(\p{L}+)\s+(.+)$/u.exec(text);
	if (serving) {
		const unit = unitOf(serving[1] as string);
		const english = ENGLISH_SERVING_WORDS.has(
			(serving[1] as string).toLowerCase(),
		);
		if (
			unit?.kind === "serving" &&
			(!english || /^of\s/i.test(serving[2] as string))
		)
			return result(original, 1, unit, serving[2] as string);
	}
	return null;
}

/** An English Serving word needs its "of": "bar of chocolate", not "tin foil". */
const ENGLISH_SERVING_WORDS = new Set([
	"piece",
	"slice",
	"bowl",
	"tub",
	"glass",
	"mug",
	"cup",
	"portion",
	"serving",
	"can",
	"tin",
	"bar",
]);

function trailing(text: string): TypedPart | null {
	// "kwark 150 g", "melk 2 glazen"
	const withUnit = new RegExp(
		String.raw`^(.+?)\s+(${NUMBER})\s*([\p{L}']+\.?)$`,
		"u",
	).exec(text);
	if (withUnit) {
		const unit = unitOf(withUnit[3] as string);
		if (unit && !endsWithLabelWord(withUnit[1] as string))
			return result(
				text,
				toNumber(withUnit[2] as string),
				unit,
				withUnit[1] as string,
			);
	}

	// "ei x2"
	const times = new RegExp(String.raw`^(.+?)\s+x\s*(${NUMBER})$`, "i").exec(
		text,
	);
	if (times)
		return result(text, toNumber(times[2] as string), null, times[1] as string);

	// "eieren 2", but not "kaas 48+" or "cola 0.0".
	const bare = new RegExp(String.raw`^(.+?)\s+(${NUMBER})$`).exec(text);
	if (
		bare &&
		!endsWithLabelWord(bare[1] as string) &&
		!/\./.test(bare[2] as string)
	)
		return result(text, toNumber(bare[2] as string), null, bare[1] as string);
	return null;
}

function endsWithLabelWord(name: string): boolean {
	const last = name.split(" ").at(-1)?.toLowerCase() ?? "";
	return NOT_AN_AMOUNT_BEFORE.has(last);
}

/** A decimal comma ("1,5 dl") is not a separator; this stands in for it. */
const DECIMAL = "\u0000";

/**
 * The typed text in parts: commas, semicolons, new lines, and "en", "and"
 * or "&" between words. Never "+": it is part of names like "Kaas 48+".
 * A comma between two digits is a decimal comma.
 */
export function splitTypedText(text: string): string[] {
	return text
		.replace(/(\d),(\d)/g, `$1${DECIMAL}$2`)
		.split(/[,;\n]|\s+(?:en|and|&)\s+/i)
		.map((part) => part.replaceAll(DECIMAL, ",").replace(/\s+/g, " ").trim())
		.filter(Boolean);
}

export function parseTypedText(text: string): TypedPart[] {
	return splitTypedText(text).map(parseTypedPart);
}

/**
 * Whether the text is a list to recognise rather than one food to search:
 * two or more parts, or one part with an explicit amount ("150 g kwark").
 * A plain "kwark" is a search.
 */
export function isTypedList(parts: readonly TypedPart[]): boolean {
	if (parts.length >= 2) return true;
	const [only] = parts;
	return Boolean(only && only.quantity !== null && only.name !== only.text);
}

/**
 * The part search results are for: the last one, as typed so far, without
 * its amount. "2 eieren, 150 g kwark, pes" searches "pes".
 */
export function activeTypedName(text: string): string {
	const parts = splitTypedText(text);
	// A trailing separator starts a new, still empty part.
	if (/(?:[,;\n+]|\s(?:en|and|&))\s*$/i.test(text)) return "";
	const last = parts.at(-1);
	return last ? parseTypedPart(last).name : "";
}

// ----------------------------------------------------------------------------
// Amounts: a part's quantity and unit in a food's own base unit.

export interface TypedFood {
	readonly baseUnit: "g" | "ml" | "serving";
	readonly name: { readonly en: string; readonly nl: string };
	readonly servings?: readonly {
		readonly label: { readonly en: string; readonly nl: string };
		readonly amount: number;
	}[];
}

export interface TypedAmount {
	/** In the food's base unit. */
	readonly amount: number;
	/** How the amount reads in the review: "2 Ei", "150 g", "1 Schaaltje". */
	readonly label: { readonly en: string; readonly nl: string };
	/** No amount, no unit, or no Serving settled it: shown with "~". */
	readonly uncertain: boolean;
}

const MEASURE_FACTOR: Record<
	TypedMeasure,
	{ unit: "g" | "ml"; factor: number }
> = {
	g: { unit: "g", factor: 1 },
	kg: { unit: "g", factor: 1000 },
	ml: { unit: "ml", factor: 1 },
	cl: { unit: "ml", factor: 10 },
	dl: { unit: "ml", factor: 100 },
	l: { unit: "ml", factor: 1000 },
};

/** Spoons and cups without a Serving on the food: the common household size. */
const HOUSEHOLD_ML: Partial<Record<TypedServing, number>> = {
	eetlepel: 15,
	theelepel: 5,
	glas: 200,
	beker: 250,
	kop: 150,
};

/** Words whose stem the general rules would get wrong. */
const IRREGULAR: Record<string, string> = {
	eieren: "ei",
	eier: "ei",
	eitje: "ei",
	eitjes: "ei",
	eggs: "egg",
	tomatoes: "tomato",
	potatoes: "potato",
	loaves: "loaf",
	penne: "penne",
};

/**
 * One word reduced to its stem, from Gather's `stemGroceryWord`: plural,
 * diminutive, a final schwa and doubled letters go, so "bananen" and
 * "banaan" both give "banan", "plakjes" gives "plak".
 */
export function stemFoodWord(input: string): string {
	let word = normaliseForSearch(input.replace(/'s$/i, "")).replace(/\s/g, "");
	const irregular = IRREGULAR[word];
	if (irregular) return irregular;
	if (word.length <= 3 || /\d/.test(word)) return word;
	if (word.endsWith("ies") && word.length > 4) word = `${word.slice(0, -3)}y`;
	for (let round = 0; round < 2; round++) {
		if (word.endsWith("en") && word.length >= 4) word = word.slice(0, -2);
		else if (
			word.endsWith("s") &&
			word.length > 3 &&
			!/(ss|us|is|aas|ees|oos|uus)$/.test(word)
		)
			word = word.slice(0, -1);
		else break;
	}
	if (word.endsWith("etje") && word.length > 6) word = word.slice(0, -4);
	else if (/[tp]je$/.test(word) && word.length > 4) word = word.slice(0, -3);
	else if (word.endsWith("je") && word.length > 4) word = word.slice(0, -2);
	word = word.replace(/([aeou])\1+/g, "$1");
	if (word.endsWith("e") && word.length > 3) word = word.slice(0, -1);
	if (/([b-df-hj-np-tv-z])\1$/.test(word)) word = word.slice(0, -1);
	if (word.endsWith("v")) word = `${word.slice(0, -1)}f`;
	else if (word.endsWith("z")) word = `${word.slice(0, -1)}s`;
	return word;
}

/** The stems of a text's words. */
export function foodWordStems(text: string): string[] {
	return text
		.toLowerCase()
		.split(/[^\p{L}\p{N}']+/u)
		.filter(Boolean)
		.map(stemFoodWord);
}

/** The first word of a Serving label: "Boterham", "Glas (200 ml)" → glas. */
function servingNoun(label: string): string | undefined {
	return label
		.toLowerCase()
		.replace(/^1\s+/, "")
		.match(/^\p{L}+/u)?.[0];
}

/** "Twee boterhammen" or "Two eggs" is more than one of something. */
const COUNTED_LABEL = /^(?:twee|drie|vier|two|three|four|\d+\s*x?\s*[^\d\s(])/i;

function servingFor(
	food: TypedFood,
	serving: TypedServing,
): NonNullable<TypedFood["servings"]>[number] | undefined {
	const words = new Set(SERVING_WORDS[serving].map(stemFoodWord));
	return food.servings?.find((option) =>
		[option.label.nl, option.label.en].some((label) => {
			if (COUNTED_LABEL.test(label)) return false;
			const noun = servingNoun(label);
			return noun !== undefined && words.has(stemFoodWord(noun));
		}),
	);
}

/**
 * One of the food itself, for "2 eieren" or "½ avocado": the Serving named
 * after the food ("Ei", "Avocado"), else "1 stuk", else the first Serving.
 */
function defaultServing(
	food: TypedFood,
	name: string,
): NonNullable<TypedFood["servings"]>[number] | undefined {
	const servings = (food.servings ?? []).filter(
		(option) => !COUNTED_LABEL.test(option.label.nl),
	);
	const typed = new Set(foodWordStems(name));
	return (
		servings.find((option) =>
			[option.label.nl, option.label.en].some((label) => {
				const noun = servingNoun(label);
				return noun !== undefined && typed.has(stemFoodWord(noun));
			}),
		) ??
		servingFor(food, "stuk") ??
		servings[0] ??
		food.servings?.[0]
	);
}

/** Grams per ml from a Serving that states both: "Glas (200 ml)" = 206 g. */
function gramsPerMl(food: TypedFood): number | undefined {
	for (const option of food.servings ?? []) {
		const ml = /\((\d+(?:[.,]\d+)?)\s*ml\)/i.exec(option.label.nl)?.[1];
		if (ml) return option.amount / Number(ml.replace(",", "."));
	}
	return undefined;
}

function formatNumber(value: number): string {
	return String(Math.round(value * 100) / 100);
}

function both(text: string) {
	return { en: text, nl: text };
}

/**
 * A part's amount in a food's own base unit. A weight or volume converts
 * where the food allows it (a per-gram food with a "Glas (200 ml)" Serving
 * takes ml); a Serving word uses the food's Serving of that name; a bare
 * number counts the food's own portion. Anything else falls back to the
 * default Serving, marked uncertain: weight never silently becomes volume.
 */
/** "1 Boterham", "2 × Ei": a Serving label is a noun, never pluralised here. */
function servingLabel(count: number, label: string): string {
	return count === 1 ? `1 ${label}` : `${formatNumber(count)} × ${label}`;
}

export function typedAmount(part: TypedPart, food: TypedFood): TypedAmount {
	const quantity = part.quantity ?? 1;
	const unit = part.unit;
	// A weight or volume that cannot convert says nothing about how many.
	const fallback = (count = quantity): TypedAmount => {
		const serving = defaultServing(food, part.name);
		if (serving)
			return {
				amount: count * serving.amount,
				label: {
					en: servingLabel(count, serving.label.en),
					nl: servingLabel(count, serving.label.nl),
				},
				uncertain: true,
			};
		const amount = food.baseUnit === "serving" ? count : 100;
		return {
			amount,
			label: both(
				food.baseUnit === "serving"
					? formatNumber(count)
					: `${amount} ${food.baseUnit}`,
			),
			uncertain: true,
		};
	};
	if (unit?.kind === "measure") {
		const { unit: measured, factor } = MEASURE_FACTOR[unit.measure];
		const value = quantity * factor;
		const label = both(`${formatNumber(quantity)} ${unit.measure}`);
		if (measured === food.baseUnit)
			return { amount: value, label, uncertain: false };
		if (measured === "ml" && food.baseUnit === "g") {
			const density = gramsPerMl(food);
			if (density) return { amount: value * density, label, uncertain: false };
		}
		return fallback(1);
	}
	if (unit?.kind === "serving") {
		const serving =
			unit.serving === "stuk"
				? defaultServing(food, part.name)
				: servingFor(food, unit.serving);
		if (serving)
			return {
				amount: quantity * serving.amount,
				label: {
					en: servingLabel(quantity, serving.label.en),
					nl: servingLabel(quantity, serving.label.nl),
				},
				uncertain: false,
			};
		const household = HOUSEHOLD_ML[unit.serving];
		if (household && food.baseUnit !== "serving") {
			const density = food.baseUnit === "ml" ? 1 : (gramsPerMl(food) ?? 1);
			return {
				amount: quantity * household * density,
				label: both(`${formatNumber(quantity)} ${unit.serving}`),
				uncertain: true,
			};
		}
		return fallback();
	}
	return fallback();
}
