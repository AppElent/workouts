import { withholdConvexCallFailure } from "@foundry/core";
import * as Sentry from "@sentry/react-native";
import type { ConvexReactClient } from "convex/react";
import { makeFunctionReference } from "convex/server";
import { instrumentConvexClient } from "./convex";
import { reportError } from "./errors";

beforeEach(() => jest.clearAllMocks());

/** The event processor the last report registered on its scope. */
function lastProcessor() {
	const callback = jest.mocked(Sentry.withScope).mock.calls.at(-1)?.[0] as
		| ((scope: unknown) => void)
		| undefined;
	let processor: ((event: object) => object) | undefined;
	callback?.({
		addEventProcessor: (next: typeof processor) => {
			processor = next;
		},
	});
	return processor;
}

function failingClient(error: unknown) {
	const reject = jest.fn(() => Promise.reject(error));
	return instrumentConvexClient({
		query: reject,
		mutation: reject,
		action: reject,
	} as unknown as ConvexReactClient);
}

it("preserves successful mutation results without sending payloads to Sentry", async () => {
	const mutation = jest.fn().mockResolvedValue("receipt");
	const client = instrumentConvexClient({
		query: jest.fn(),
		mutation,
		action: jest.fn(),
	} as unknown as ConvexReactClient);
	const reference = makeFunctionReference<"mutation">("sets:log");
	const args = { weight: 80, notes: "private" };
	expect(await client.mutation(reference, args)).toBe("receipt");
	expect(mutation).toHaveBeenCalledWith(reference, args);
	expect(Sentry.startSpan).toHaveBeenCalledWith(
		{ name: "sets:log", op: "convex.mutation" },
		expect.any(Function),
	);
	expect(Sentry.captureException).not.toHaveBeenCalled();
});

it.each(["query", "mutation", "action"] as const)(
	"reports a caught %s failure once, as its function and error class only",
	async (kind) => {
		const error = new Error(
			"[CONVEX M(nutritionDiary:apply)] [Request ID: 1] Server Error\nUncaught TypeError: jane@example.nl",
		);
		const client = failingClient(error);
		const reference = makeFunctionReference<typeof kind>(
			"nutritionDiary:apply",
		);
		const call = client[kind] as unknown as (
			ref: unknown,
			args: unknown,
		) => Promise<unknown>;
		await expect(call(reference, {})).rejects.toBe(error);
		await Promise.resolve();
		expect(Sentry.captureException).toHaveBeenCalledWith(error);
		reportError(error, "route.render");
		expect(Sentry.captureException).toHaveBeenCalledTimes(1);

		const event = lastProcessor()?.({
			exception: { values: [{ type: "Error", value: error.message }] },
		});
		expect(JSON.stringify(event)).not.toContain("jane");
		expect(event).toEqual(
			withholdConvexCallFailure(
				{ exception: { values: [{ type: "Error" }] } },
				{ func: "nutritionDiary:apply", kind, errorClass: "TypeError" },
			),
		);
	},
);

it("does not report an expected ConvexError", async () => {
	const refusal = Object.assign(new Error("sessionEnded"), {
		name: "ConvexError",
		data: "sessionEnded",
	});
	const client = failingClient(refusal);
	await expect(
		client.action(makeFunctionReference<"action">("sessions:finish"), {}),
	).rejects.toBe(refusal);
	await Promise.resolve();
	expect(Sentry.captureException).not.toHaveBeenCalled();
});

it("leaves query watch updates unlogged unless query debugging is enabled", () => {
	const onUpdate = jest.fn();
	const client = instrumentConvexClient({
		query: jest.fn(),
		mutation: jest.fn(),
		action: jest.fn(),
		watchQuery: () => ({ onUpdate, localQueryResult: jest.fn() }),
	} as unknown as ConvexReactClient);
	const watch = client.watchQuery(
		makeFunctionReference<"query">("routines:list"),
		{},
	);
	expect(watch.onUpdate).toBe(onUpdate);
});
