import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import {
	isRealIsoDate,
	NUTRIENT_KEYS,
	NUTRIENT_UNITS,
	type NutrientKey,
	type NutrientTotal,
	type NutrientValue,
	normalizePersonalFood,
	type PersonalFood,
	personalFoodServingOptions,
	type ServingOption,
	type ShippedFoodId,
	servingOptions,
	weekStartMonday,
} from "@foundry/core";
import {
	foodSnapshot,
	getShippedFood,
	type LibraryFood,
	searchShippedFoods,
} from "@foundry/core/shipped-foods";
import type { FunctionReturnType } from "convex/server";
import { z } from "zod";
import {
	defineTool,
	type FoundryBackend,
	ToolInputError,
	today,
	toolError,
} from "./define";

export const date = z
	.string()
	.regex(/^\d{4}-\d{2}-\d{2}$/)
	.describe("Calendar day as YYYY-MM-DD in the user's own time zone");
export const meal = z.enum(["breakfast", "lunch", "dinner", "snacks"]);
export const idempotencyKey = z
	.string()
	.min(8)
	.max(100)
	.describe(
		"Unique key for this write, such as a UUID. Reuse it only when retrying the same write.",
	);

/** Shipped food IDs already carry this prefix; personal ones get PERSONAL. */
const SHIPPED = "shipped:";
const PERSONAL = "personal:";

/** Nutrient figures as plain numbers; null when the source has no figure. */
export function flatNutrients(
	nutrients: Partial<Record<NutrientKey, NutrientValue>>,
): Record<string, number | "trace" | null> {
	const out: Record<string, number | "trace" | null> = {};
	for (const key of NUTRIENT_KEYS) {
		const value = nutrients[key];
		const name = `${key}_${NUTRIENT_UNITS[key]}`;
		if (!value || value.kind === "absent") out[name] = null;
		else if (value.kind === "trace") out[name] = "trace";
		else out[name] = Math.round(value.amount * 10) / 10;
	}
	return out;
}

/** Day totals in `flatNutrients`' shape: a total is a sum, never trace or absent. */
function flatTotals(
	totals: Record<NutrientKey, NutrientTotal>,
): Record<string, number> {
	const out: Record<string, number> = {};
	for (const key of NUTRIENT_KEYS)
		out[`${key}_${NUTRIENT_UNITS[key]}`] =
			Math.round(totals[key].amount * 10) / 10;
	return out;
}

type DiaryDay = FunctionReturnType<typeof api.nutritionDiary.day>;

function diaryDay(day: DiaryDay) {
	return {
		date: day.date,
		entries: day.entries.map((entry) => ({
			id: entry._id,
			meal: entry.meal,
			name: entry.name.en,
			serving: entry.serving.en,
			quantity: entry.quantity,
			amount: entry.amount,
			baseUnit: entry.baseUnit,
			estimated: entry.estimated === true,
			combo: entry.comboGroup?.name,
			nutrients: flatNutrients(entry.nutrients),
		})),
		totals: flatTotals(day.totals),
	};
}

function servingList(options: readonly ServingOption[]) {
	return options.map((option, index) => ({
		servingIndex: index,
		label: option.label.en,
		amount: option.amount,
		unit: "unit" in option ? option.unit : undefined,
	}));
}

async function personalFoods(backend: FoundryBackend, query: string) {
	const page = await backend.query(api.nutritionLibrary.browse, {
		query,
		paginationOpts: { numItems: 10, cursor: null },
	});
	const foods: PersonalFood[] = [];
	for (const record of page.page) {
		if (record.kind !== "food" || record.deleted || !record.payload) continue;
		try {
			foods.push(normalizePersonalFood(JSON.parse(record.payload)));
		} catch {
			// A record this server cannot read is skipped, not fatal to search.
		}
	}
	return foods;
}

export async function libraryFood(
	backend: FoundryBackend,
	foodId: string,
): Promise<LibraryFood> {
	if (foodId.startsWith(SHIPPED)) {
		const food = getShippedFood(foodId as ShippedFoodId);
		if (food) return { kind: "shipped", food };
	}
	if (foodId.startsWith(PERSONAL)) {
		const id = foodId.slice(PERSONAL.length);
		const [record] = await backend.query(api.nutritionLibrary.getMany, {
			ids: [id],
		});
		if (record?.kind === "food" && !record.deleted && record.payload) {
			return {
				kind: "personal",
				food: normalizePersonalFood(JSON.parse(record.payload)),
			};
		}
	}
	throw new ToolInputError("Food not found. Use an ID from search_foods.");
}

export function libraryServings(source: LibraryFood): ServingOption[] {
	return source.kind === "shipped"
		? servingOptions(source.food)
		: personalFoodServingOptions(source.food);
}

async function writeEntry(
	backend: FoundryBackend,
	userId: string,
	idempotencyKey: string,
	entry: Record<string, unknown> & { date: string },
) {
	const clientEntryId = `mcp:${idempotencyKey}`;
	const result = await backend.mutation(api.nutritionDiary.applyOperation, {
		operationId: clientEntryId,
		expectedSubject: userId,
		operation: {
			kind: "create",
			entry: { ...entry, clientEntryId } as never,
		},
	});
	return result.entryIds[0];
}

async function createEntry(
	backend: FoundryBackend,
	userId: string,
	idempotencyKey: string,
	entry: Record<string, unknown> & { date: string },
) {
	const entryId = await writeEntry(backend, userId, idempotencyKey, entry);
	const day = await backend.query(api.nutritionDiary.day, {
		date: entry.date,
	});
	return { entryId, day: diaryDay(day) };
}

export const nutritionTools = [
	defineTool({
		name: "get_nutrition_day",
		title: "Get nutrition day",
		description:
			"Return one day of the user's Nutrition Diary: each entry with its meal, serving, and nutrients, plus day totals. Energy is kcal; salt, fibre, and macros are grams.",
		access: "read",
		input: { date: date.optional() },
		async run({ date: day }, { backend, now }) {
			const result = await backend.query(api.nutritionDiary.day, {
				date: day ?? today(now()),
			});
			return diaryDay(result);
		},
	}),
	defineTool({
		name: "get_nutrition_week",
		title: "Get nutrition week",
		description:
			"Return a Monday-to-Sunday review: per-day totals against goals, plus energy and protein averages. Any day of the week selects the week that contains it.",
		access: "read",
		input: {
			startDate: date.describe(
				"Any day in the week, YYYY-MM-DD; the review starts on that week's Monday",
			),
		},
		async run({ startDate }, { backend, now }) {
			if (!isRealIsoDate(startDate))
				throw new ToolInputError("startDate must be a real YYYY-MM-DD date.");
			return await backend.query(api.nutritionReview.week, {
				startDate: weekStartMonday(startDate),
				today: today(now()),
			});
		},
	}),
	defineTool({
		name: "get_nutrition_goals",
		title: "Get nutrition goals",
		description: "Return the nutrition goals in force on a day.",
		access: "read",
		input: { date: date.optional() },
		async run({ date: day }, { backend, now }) {
			return await backend.query(api.nutritionGoals.forDate, {
				date: day ?? today(now()),
			});
		},
	}),
	defineTool({
		name: "search_foods",
		title: "Search foods",
		description:
			"Search the Food Library: the user's Personal Foods first, then shipped foods (NEVO and others), in English or Dutch. Returns food IDs and serving choices for log_food. Shipped nutrients are per 100 g or ml.",
		access: "read",
		input: {
			query: z.string().min(1).max(100),
			limit: z.number().int().min(1).max(25).default(10),
		},
		async run({ query, limit }, { backend }) {
			const personal = (await personalFoods(backend, query)).map((food) => ({
				foodId: `${PERSONAL}${food.id}`,
				name: food.name.en,
				kind: "personal",
				baseUnit: food.baseUnit,
				servings: servingList(personalFoodServingOptions(food)),
			}));
			const shipped = searchShippedFoods(query, {
				scope: "all",
				limit,
			}).map(({ food }) => ({
				foodId: food.id,
				name: food.name.en,
				nameNl: food.name.nl,
				kind: "shipped",
				baseUnit: food.baseUnit,
				per100: flatNutrients(food.nutrients),
				servings: servingList(servingOptions(food)),
			}));
			return { foods: [...personal, ...shipped].slice(0, limit) };
		},
	}),
	defineTool({
		name: "save_food_review",
		title: "Save reviewed foods",
		description:
			"Save the food log card after the user presses Log. Retry unconfirmed rows with their original keys.",
		access: "write",
		meta: { ui: { visibility: ["app"] } },
		input: {
			confirmed: z
				.literal(true)
				.describe("Only after the user presses Log on the reviewed card."),
			date,
			meal,
			items: z
				.array(
					z.object({
						idempotencyKey,
						foodId: z.string().min(1).max(512),
						servingIndex: z.number().int().min(0),
						quantity: z.number().positive().max(10000),
					}),
				)
				.min(1)
				.max(20),
		},
		async run({ date, meal, items }, { backend, access }) {
			if (
				new Set(items.map((item) => item.idempotencyKey)).size !== items.length
			)
				throw new ToolInputError("Each row needs its own key.");
			// Keep the original per-row diary receipts, including for cards saved in part
			// by older views. A rejected row must not stop the rest of the meal.
			const results = [];
			for (const item of items) {
				const { idempotencyKey, foodId, servingIndex, quantity } = item;
				try {
					const source = await libraryFood(backend, foodId);
					const serving = libraryServings(source)[servingIndex];
					if (!serving)
						throw new ToolInputError("Serving no longer available.");
					const entryId = await writeEntry(
						backend,
						access.userId,
						idempotencyKey,
						{ ...foodSnapshot(source, serving, quantity), date, meal },
					);
					results.push({ idempotencyKey, entryId });
				} catch (error) {
					const failure = toolError(error);
					results.push({
						idempotencyKey,
						error:
							error instanceof ToolInputError
								? "unavailable"
								: (failure.structuredContent?.error.code ?? "unconfirmed"),
					});
				}
			}
			return { results };
		},
	}),
	defineTool({
		name: "log_food",
		title: "Log food",
		description:
			"Log a food from search_foods to the Nutrition Diary. Pick a servingIndex from its servings and a quantity of that serving; the base-unit serving (g or ml) takes the amount as quantity.",
		access: "write",
		input: {
			idempotencyKey,
			date,
			meal,
			foodId: z.string().min(1),
			servingIndex: z.number().int().min(0),
			quantity: z.number().positive().max(10000),
		},
		async confirm({ date, meal, foodId, servingIndex, quantity }, { backend }) {
			const source = await libraryFood(backend, foodId);
			const serving = libraryServings(source)[servingIndex];
			if (!serving)
				throw new ToolInputError(
					"Unknown servingIndex. Use one from search_foods.",
				);
			return `Log ${source.food.name.en}, ${quantity} × ${serving.label.en}, for ${meal} on ${date}?`;
		},
		async run(
			{ idempotencyKey, date, meal, foodId, servingIndex, quantity },
			{ backend, access },
		) {
			const source = await libraryFood(backend, foodId);
			const serving = libraryServings(source)[servingIndex];
			if (!serving)
				throw new ToolInputError(
					"Unknown servingIndex. Use one from search_foods.",
				);
			return createEntry(backend, access.userId, idempotencyKey, {
				...foodSnapshot(source, serving, quantity),
				date,
				meal,
			});
		},
	}),
	defineTool({
		name: "log_custom_food",
		title: "Log custom food",
		description:
			"Log a one-off food that is not in the Food Library, with nutrients you estimate for the whole portion. The entry is marked as estimated.",
		access: "write",
		input: {
			idempotencyKey,
			date,
			meal,
			name: z.string().min(1).max(200),
			portion: z
				.string()
				.min(1)
				.max(100)
				.describe("Portion description, such as '1 bowl'"),
			energyKcal: z.number().min(0).max(10000),
			proteinG: z.number().min(0).max(1000).optional(),
			carbsG: z.number().min(0).max(1000).optional(),
			fatG: z.number().min(0).max(1000).optional(),
			saturatedFatG: z.number().min(0).max(1000).optional(),
			fibreG: z.number().min(0).max(1000).optional(),
			sugarsG: z.number().min(0).max(1000).optional(),
			saltG: z.number().min(0).max(100).optional(),
		},
		confirm: (input) => {
			const macros = [
				input.proteinG === undefined ? "" : `${input.proteinG} g protein`,
				input.carbsG === undefined ? "" : `${input.carbsG} g carbs`,
				input.fatG === undefined ? "" : `${input.fatG} g fat`,
				input.saturatedFatG === undefined
					? ""
					: `${input.saturatedFatG} g saturated fat`,
				input.fibreG === undefined ? "" : `${input.fibreG} g fibre`,
				input.sugarsG === undefined ? "" : `${input.sugarsG} g sugars`,
				input.saltG === undefined ? "" : `${input.saltG} g salt`,
			].filter(Boolean);
			const figures = [`${input.energyKcal} kcal`, ...macros].join(", ");
			return `Log ${input.name} (${input.portion}: ${figures}) for ${input.meal} on ${input.date}? These are estimates.`;
		},
		async run(input, { backend, access }) {
			const figure = (amount: number | undefined): NutrientValue =>
				amount === undefined ? { kind: "absent" } : { kind: "value", amount };
			return createEntry(backend, access.userId, input.idempotencyKey, {
				date: input.date,
				meal: input.meal,
				name: { en: input.name, nl: input.name },
				serving: { en: input.portion, nl: input.portion },
				quantity: 1,
				amount: 1,
				baseUnit: "serving",
				estimated: true,
				nutrients: {
					energy: figure(input.energyKcal),
					protein: figure(input.proteinG),
					carbs: figure(input.carbsG),
					fat: figure(input.fatG),
					saturatedFat: figure(input.saturatedFatG),
					fibre: figure(input.fibreG),
					sugars: figure(input.sugarsG),
					salt: figure(input.saltG),
				},
				provenance: { source: "oneOff" },
			});
		},
	}),
	defineTool({
		name: "update_diary_entry",
		title: "Update diary entry",
		description:
			"Move a Nutrition Diary entry to another day or meal, or change its quantity (its nutrients rescale).",
		access: "write",
		annotations: { idempotentHint: true },
		input: {
			idempotencyKey,
			entryId: z.string().min(1),
			date: date.optional(),
			meal: meal.optional(),
			quantity: z.number().positive().max(10000).optional(),
		},
		async run(
			{ idempotencyKey, entryId, date, meal, quantity },
			{ backend, access },
		) {
			if (date === undefined && meal === undefined && quantity === undefined)
				throw new ToolInputError(
					"Change at least one of date, meal, quantity.",
				);
			await backend.mutation(api.nutritionDiary.applyOperation, {
				operationId: `mcp:${idempotencyKey}`,
				expectedSubject: access.userId,
				operation: {
					kind: "update",
					target: {
						kind: "serverId",
						id: entryId as Id<"nutritionDiaryEntries">,
					},
					date,
					meal,
					quantity,
				},
			});
			return { entryId, updated: true };
		},
	}),
];
