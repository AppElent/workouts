import {
	foodWordStems,
	isTypedList,
	type Locale,
	parseTypedText,
	stemFoodWord,
	type TypedPart,
	typedAmount,
} from "@foundry/core";
import type { ReviewItem } from "../nutrition-ai";
import { type AssistanceFood, searchAssistanceFoods } from "./assistance-foods";

/**
 * Typed text recognised on the phone, with no AI (APP-626): each part either
 * matched a Shipped or Personal Food with an amount, or stays unmatched and
 * is never logged on its own.
 */

/** A part nothing matched: shown as "Niet herkend · wordt niet gelogd". */
export type UnmatchedPart = {
	readonly key: string;
	/** As typed, amount and all: what "Vraag hulp" sends and "Kies zelf" searches. */
	readonly text: string;
	readonly name: string;
};

export type TypedRecognition = {
	/** Whether the text is a list at all; a plain "kwark" is a search. */
	readonly list: boolean;
	/** Recognised parts, in typed order. */
	readonly items: readonly ReviewItem[];
	readonly unmatched: readonly UnmatchedPart[];
};

/** Rows recognised locally carry this key prefix, so AI rows never collide. */
export const TYPED_KEY = "typed-";

export function isTypedRow(item: ReviewItem): boolean {
	return item.key.startsWith(TYPED_KEY);
}

/** "Brood" is the head of "Volkorenbrood"; "melk" is not "Melkchocolade". */
function sameWord(typed: string, word: string): boolean {
	return word === typed || (typed.length >= 4 && word.endsWith(typed));
}

/**
 * Every typed word must be in the food's name, in either language: "kaas"
 * is Kaas 30+, but "ei" is not Eierkoek.
 */
function namesTheFood(name: string, food: AssistanceFood): boolean {
	const typed = foodWordStems(name);
	if (!typed.length) return false;
	return [food.name.nl, food.name.en].some((label) => {
		const words = foodWordStems(label);
		return typed.every((stem) => words.some((word) => sameWord(stem, word)));
	});
}

/**
 * The food a typed name means, or none. Their own foods come first, then
 * the shipped search order. "Eggs" also searches "egg": the search does not
 * stem plurals.
 */
export function matchTypedFood(
	name: string,
	catalog: readonly AssistanceFood[],
	locale: Locale,
): AssistanceFood | undefined {
	const singular = name
		.split(/\s+/)
		.map((word) => {
			const stem = stemFoodWord(word);
			return stem.length >= 2 && word.toLowerCase().startsWith(stem)
				? stem
				: word;
		})
		.join(" ");
	const terms = singular === name ? [name] : [name, singular];
	const found = terms
		.flatMap((term) => searchAssistanceFoods(term, catalog, locale, 8))
		// A per-serving food has no grams to count an amount in.
		.filter((food) => food.baseUnit !== "serving" && namesTheFood(name, food));
	// "Egg (raw)" before "Omelette/scrambled eggs": the name that starts with it.
	const rank = (food: AssistanceFood) =>
		food.kind === "personal" ? 0 : startsWithTyped(name, food) ? 1 : 2;
	return found
		.map((food, order) => ({ food, order }))
		.sort((a, b) => rank(a.food) - rank(b.food) || a.order - b.order)[0]?.food;
}

function startsWithTyped(name: string, food: AssistanceFood): boolean {
	const [first] = foodWordStems(name);
	return [food.name.nl, food.name.en].some((label) => {
		const [word] = foodWordStems(label);
		return first !== undefined && word !== undefined && sameWord(first, word);
	});
}

function reviewItem(
	part: TypedPart,
	food: AssistanceFood,
	index: number,
	locale: Locale,
): ReviewItem {
	const { amount, label, uncertain } = typedAmount(part, food);
	const perMl = food.baseUnit === "ml";
	return {
		key: `${TYPED_KEY}${index}`,
		described: part.name,
		amount,
		unit: perMl ? "ml" : "g",
		grams: amount,
		...(perMl ? { ml: amount } : {}),
		amountLabel: label[locale],
		confidence: "high",
		candidates: [food],
		food,
		...(uncertain ? { portionGuessed: true } : {}),
	};
}

export function recogniseTypedText(
	text: string,
	catalog: readonly AssistanceFood[],
	locale: Locale,
): TypedRecognition {
	const parts = parseTypedText(text);
	const items: ReviewItem[] = [];
	const unmatched: UnmatchedPart[] = [];
	parts.forEach((part, index) => {
		const food = matchTypedFood(part.name, catalog, locale);
		if (food) items.push(reviewItem(part, food, index, locale));
		else
			unmatched.push({
				key: `unmatched-${index}`,
				text: part.text,
				name: part.name,
			});
	});
	return { list: isTypedList(parts), items, unmatched };
}
