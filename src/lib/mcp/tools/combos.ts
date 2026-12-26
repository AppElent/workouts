import { api } from "@convex/_generated/api";
import {
	type Combo,
	canonicalJson,
	comboNutrients,
	LIBRARY_GET_MANY_LIMIT,
	normalizeCombo,
	normalizePersonalFood,
	PERSONAL_FOOD_TEXT_LIMIT,
	rescaleToQuantity,
} from "@foundry/core";
import {
	foodSnapshot,
	foodSnapshotAtAmount,
	getShippedFood,
	type LibraryFood,
} from "@foundry/core/shipped-foods";
import type { FunctionReturnType } from "convex/server";
import { z } from "zod";
import {
	defineTool,
	type FoundryBackend,
	type ToolContext,
	ToolInputError,
} from "./define";
import {
	date,
	flatNutrients,
	idempotencyKey,
	libraryServings,
	meal,
} from "./nutrition";

type RecordRow = FunctionReturnType<
	typeof api.nutritionLibrary.getMany
>[number];
const comboId = z.string().min(1).max(500);
const revision = z
	.number()
	.int()
	.positive()
	.describe("Revision from list_combos");
const quantity = z.number().positive().max(10000);
const foodItem = z.strictObject({
	foodId: z.string().min(1).max(512),
	servingIndex: z.number().int().nonnegative(),
	quantity,
});
const retainedItem = z.strictObject({
	partId: z.string().min(1),
	quantity: quantity.optional(),
});
const name = z.string().trim().min(1).max(PERSONAL_FOOD_TEXT_LIMIT);

function readCombo(row?: Pick<RecordRow, "kind" | "deleted" | "payload">) {
	if (row?.kind !== "combo" || row.deleted || !row.payload)
		throw new ToolInputError("Combo not found. Use list_combos.");
	return normalizeCombo(JSON.parse(row.payload));
}

async function sources(backend: FoundryBackend, ids: string[]) {
	const personal = [
		...new Set(
			ids.filter((id) => id.startsWith("personal:")).map((id) => id.slice(9)),
		),
	];
	const foods = new Map<string, LibraryFood>();
	for (let i = 0; i < personal.length; i += LIBRARY_GET_MANY_LIMIT) {
		const rows = await backend.query(api.nutritionLibrary.getMany, {
			ids: personal.slice(i, i + LIBRARY_GET_MANY_LIMIT),
		});
		for (const row of rows)
			if (row.kind === "food" && !row.deleted && row.payload)
				foods.set(`personal:${row.id}`, {
					kind: "personal",
					food: normalizePersonalFood(JSON.parse(row.payload)),
				});
	}
	for (const id of ids)
		if (id.startsWith("shipped:")) {
			const food = getShippedFood(id);
			if (food) foods.set(id, { kind: "shipped", food });
		}
	return foods;
}

function sourceId({ reference }: Combo["parts"][number]) {
	if (reference.kind === "oneOff") return undefined;
	return reference.kind === "personal"
		? `personal:${reference.foodId}`
		: reference.foodId;
}

async function resolve(backend: FoundryBackend, combos: Combo[]) {
	const foods = await sources(
		backend,
		combos.flatMap((c) =>
			c.parts.map(sourceId).filter((id) => id !== undefined),
		),
	);
	return combos.map((combo) => ({
		...combo,
		parts: combo.parts.map((part) => {
			const id = sourceId(part);
			const food = id ? foods.get(id) : undefined;
			// A saved amount cannot be reinterpreted in a different unit.
			const source =
				food?.food.baseUnit === part.snapshot.baseUnit ? food : undefined;
			return {
				...part,
				available: id === undefined || !!source,
				snapshot: source
					? foodSnapshotAtAmount(source, part.snapshot)
					: part.snapshot,
			};
		}),
	}));
}

function describeCombo(combo: Combo, revision: number) {
	return {
		comboId: combo.id,
		revision,
		name: combo.name,
		items: combo.parts.map((part) => ({
			partId: part.id,
			foodId: sourceId(part),
			name: part.snapshot.name.en,
			quantity: part.snapshot.quantity,
			serving: part.snapshot.serving.en,
			amount: part.snapshot.amount,
			baseUnit: part.snapshot.baseUnit,
			available: !("available" in part) || part.available,
		})),
		totals: flatNutrients(comboNutrients(combo)),
	};
}

async function selected(backend: FoundryBackend, id: string) {
	const rows = await backend.query(api.nutritionLibrary.getMany, { ids: [id] });
	const row = rows.find((row) => row.id === id);
	return { combo: readCombo(row), revision: row?.revision };
}

type Edit = {
	idempotencyKey: string;
	name?: string;
	items?: (z.infer<typeof foodItem> | z.infer<typeof retainedItem>)[];
	comboId?: string;
	revision?: number;
};

async function draft(input: Edit, backend: FoundryBackend) {
	const old = input.comboId
		? (await selected(backend, input.comboId)).combo
		: undefined;
	if (!input.name && !input.items)
		throw new ToolInputError("Supply a name or items.");
	const foods = await sources(
		backend,
		input.items?.flatMap((item) => ("foodId" in item ? [item.foodId] : [])) ??
			[],
	);
	const parts =
		input.items?.map((item, index) => {
			if ("partId" in item) {
				const part = old?.parts.find((p) => p.id === item.partId);
				if (!part) throw new ToolInputError("Unknown partId. Use list_combos.");
				return item.quantity === undefined
					? part
					: {
							...part,
							snapshot: rescaleToQuantity(part.snapshot, item.quantity),
						};
			}
			const source = foods.get(item.foodId);
			if (!source)
				throw new ToolInputError("Food not found. Use search_foods.");
			const serving = libraryServings(source)[item.servingIndex];
			if (!serving)
				throw new ToolInputError("Unknown servingIndex. Use search_foods.");
			return {
				id: `mcp:${input.idempotencyKey}:${index}`,
				reference: { kind: source.kind, foodId: source.food.id },
				snapshot: foodSnapshot(source, serving, item.quantity),
			};
		}) ??
		old?.parts ??
		[];
	if (new Set(parts.map((p) => p.id)).size !== parts.length)
		throw new ToolInputError("Use each partId only once.");
	return normalizeCombo({
		id: old?.id ?? `mcp:${input.idempotencyKey}`,
		name: input.name ?? old?.name,
		parts,
		createdAt: 0,
		updatedAt: 0,
	});
}

function contents(combo: Combo) {
	return combo.parts
		.map(({ snapshot: s }) => `${s.name.en} (${s.quantity} × ${s.serving.en})`)
		.join(", ");
}

function replayCombo(diary: boolean) {
	return async (
		input: { idempotencyKey: string },
		{ backend }: ToolContext,
	) => {
		const prior = await backend.query(api.nutritionLibrary.comboReceipt, {
			operationId: `mcp:${input.idempotencyKey}`,
			comboRequest: canonicalJson(input),
			diary,
		});
		if (!prior) return undefined;
		return "record" in prior
			? describeCombo(readCombo(prior.record), prior.record.revision)
			: { entryIds: prior.entryIds };
	};
}

async function confirmSave(input: Edit, { backend }: ToolContext) {
	const combo = await draft(input, backend);
	return `${input.comboId ? "Replace" : "Create"} saved combo ${combo.name} with ${contents(combo)}?`;
}

async function save(input: Edit, { backend, access }: ToolContext) {
	const operationId = `mcp:${input.idempotencyKey}`;
	const comboRequest = canonicalJson(input);
	const combo = await draft(input, backend);
	const { record } = await backend.mutation(api.nutritionLibrary.save, {
		operationId,
		expectedSubject: access.userId,
		comboRequest,
		operation: {
			kind: "upsert",
			expectedRevision: input.revision ?? 0,
			record: { id: combo.id, kind: "combo", payload: JSON.stringify(combo) },
		},
	});
	return describeCombo(readCombo(record), record.revision);
}

async function forLog(backend: FoundryBackend, id: string, revision: number) {
	const current = await selected(backend, id);
	if (current.revision !== revision)
		throw new ToolInputError("Combo changed. Check list_combos again.");
	const [combo] = await resolve(backend, [current.combo]);
	if (combo.parts.some((p) => !p.available))
		throw new ToolInputError(
			"Replace or remove unavailable foods before logging this combo.",
		);
	return combo;
}

export const comboTools = [
	defineTool({
		name: "list_combos",
		title: "List saved combos",
		description:
			"List or search saved meal combos by name. Items and nutrition totals are for one whole combo. Unavailable foods show saved figures.",
		access: "read",
		input: {
			query: z.string().max(200).default(""),
			cursor: z.string().optional(),
		},
		async run({ query, cursor }, { backend }) {
			const page = await backend.query(api.nutritionLibrary.browse, {
				query,
				category: "combo",
				paginationOpts: { numItems: 10, cursor: cursor ?? null },
			});
			const combos = await resolve(backend, page.page.map(readCombo));
			return {
				combos: combos.map((combo, i) =>
					describeCombo(combo, page.page[i].revision),
				),
				nextCursor: page.isDone ? null : page.continueCursor,
			};
		},
	}),
	defineTool({
		name: "create_combo",
		title: "Create saved combo",
		description:
			"Save a named meal from search_foods servings without logging it.",
		access: "write",
		input: { idempotencyKey, name, items: z.array(foodItem).min(1).max(100) },
		replay: replayCombo(false),
		confirm: confirmSave,
		run: save,
	}),
	defineTool({
		name: "update_combo",
		title: "Update saved combo",
		description:
			"Rename or replace the complete items list. Keep items by partId with optional new quantity, or add search_foods servings. Omitted parts are removed when items is provided. Past logs stay unchanged.",
		access: "write",
		annotations: { destructiveHint: true },
		input: {
			idempotencyKey,
			comboId,
			revision,
			name: name.optional(),
			items: z
				.array(z.union([foodItem, retainedItem]))
				.min(1)
				.max(100)
				.optional(),
		},
		replay: replayCombo(false),
		confirm: confirmSave,
		run: save,
	}),
	defineTool({
		name: "log_combo",
		title: "Log saved combo",
		description:
			"Log a saved meal from list_combos as one group. Use multiplier 0.5 for half.",
		access: "write",
		input: {
			idempotencyKey,
			comboId,
			revision,
			date,
			meal,
			multiplier: quantity.default(1),
		},
		replay: replayCombo(true),
		async confirm(input, { backend }) {
			const combo = await forLog(backend, input.comboId, input.revision);
			return `Log ${input.multiplier} × ${combo.name} (${contents(combo)}) for ${input.meal} on ${input.date}?`;
		},
		async run(input, { backend, access }) {
			const operationId = `mcp:${input.idempotencyKey}`;
			const comboRequest = canonicalJson(input);
			const combo = await forLog(backend, input.comboId, input.revision);
			const comboGroup = {
				id: operationId,
				comboId: combo.id,
				name: combo.name,
			};
			const entries = combo.parts.map(({ snapshot }, i) => ({
				...rescaleToQuantity(snapshot, snapshot.quantity * input.multiplier),
				comboGroup,
				clientEntryId: `${operationId}:${i}`,
			}));
			const { entryIds } = await backend.mutation(
				api.nutritionDiary.applyOperation,
				{
					operationId,
					expectedSubject: access.userId,
					checkedCombo: { revision: input.revision, request: comboRequest },
					operation: {
						kind: "createBatch",
						date: input.date,
						meal: input.meal,
						entries,
					},
				},
			);
			return { entryIds };
		},
	}),
];
