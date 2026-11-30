import * as Sentry from "@sentry/react";
import type { ConvexReactClient } from "convex/react";
import { makeFunctionReference } from "convex/server";
import { afterAll, beforeEach, expect, it } from "vitest";
import { instrumentConvexClient } from "./convex";
import { reportError } from "./errors";

// The real browser SDK: what would leave the browser for a Convex call failure
// the UI catches and only shows (APP-1053).
const sent: Sentry.ErrorEvent[] = [];
Sentry.init({
	dsn: "https://public@o0.ingest.sentry.io/0",
	defaultIntegrations: false,
	beforeSend: (event) => {
		sent.push(event);
		return null;
	},
});
afterAll(() => Sentry.close());
beforeEach(() => {
	sent.length = 0;
});

function failingClient(error: unknown) {
	const reject = () => Promise.reject(error);
	return instrumentConvexClient({
		query: reject,
		mutation: reject,
		action: reject,
	} as unknown as ConvexReactClient);
}

it.each(["query", "mutation", "action"] as const)(
	"sends a caught %s failure once, as its function and error class only",
	async (kind) => {
		const error = new Error(
			"[CONVEX M(sets:log)] [Request ID: 1] Server Error\nUncaught TypeError: jane@example.nl 80 kg",
		);
		const client = failingClient(error);
		const reference = makeFunctionReference<typeof kind>("sets:log");
		const call = client[kind] as unknown as (
			ref: unknown,
			args: unknown,
		) => Promise<unknown>;
		// The UI catches it and shows an error state.
		await expect(call(reference, { notes: "private" })).rejects.toBe(error);
		// An error boundary or the caller's own report sees the same error later.
		reportError(error, "route.render");
		await Sentry.flush(100);

		expect(sent).toHaveLength(1);
		const text = JSON.stringify(sent[0]);
		expect(text).not.toContain("jane");
		expect(text).not.toContain("80 kg");
		expect(text).not.toContain("private");
		expect(sent[0]).toMatchObject({
			level: "error",
			tags: { func: "sets:log", func_type: kind },
			fingerprint: ["convex-call-failure", "sets:log"],
			exception: {
				values: [
					{
						type: "ConvexCallFailed",
						value: "sets:log: TypeError (message withheld)",
					},
				],
			},
		});
		expect(
			sent[0].exception?.values?.[0]?.stacktrace?.frames?.length,
		).toBeGreaterThan(0);
	},
);

it("does not send an expected ConvexError", async () => {
	const refusal = Object.assign(new Error('{"code":"sessionEnded"}'), {
		name: "ConvexError",
		data: { code: "sessionEnded" },
	});
	const client = failingClient(refusal);
	await expect(
		client.mutation(makeFunctionReference<"mutation">("sets:log"), {}),
	).rejects.toBe(refusal);
	await Sentry.flush(100);
	expect(sent).toHaveLength(0);
});

it("returns a successful result untouched", async () => {
	const client = instrumentConvexClient({
		query: () => Promise.resolve("q"),
		mutation: () => Promise.resolve("receipt"),
		action: () => Promise.resolve("a"),
	} as unknown as ConvexReactClient);
	expect(
		await client.mutation(makeFunctionReference<"mutation">("sets:log"), {}),
	).toBe("receipt");
	await Sentry.flush(100);
	expect(sent).toHaveLength(0);
});

it("sends a failed subscription once across renders, without its message", async () => {
	const client = instrumentConvexClient({
		query: () => Promise.resolve(),
		mutation: () => Promise.resolve(),
		action: () => Promise.resolve(),
		// Convex builds a new error on every read of a failed result, and
		// `useQueries` makes a new watch on every render.
		watchQuery: () => ({
			localQueryResult: () => {
				throw new Error(
					"[CONVEX Q(routines:list)] [Request ID: 1] Server Error\nUncaught TypeError: jane@example.nl",
				);
			},
		}),
	} as unknown as ConvexReactClient);
	let thrown: unknown;
	for (let render = 0; render < 3; render++) {
		try {
			client
				.watchQuery(makeFunctionReference<"query">("routines:list"), {})
				.localQueryResult();
		} catch (error) {
			thrown = error;
		}
	}
	// A hook that throws into render hands the error to the boundary.
	reportError(thrown, "route.render");
	await Sentry.flush(100);

	expect(sent).toHaveLength(1);
	expect(JSON.stringify(sent[0])).not.toContain("jane");
	expect(sent[0]).toMatchObject({
		tags: { func: "routines:list", func_type: "query" },
		exception: {
			values: [{ value: "routines:list: TypeError (message withheld)" }],
		},
	});
});

it("does not send an expected ConvexError an error boundary catches", async () => {
	const refusal = Object.assign(new Error('{"code":"notFound"}'), {
		name: "ConvexError",
		data: { code: "notFound" },
	});
	reportError(refusal, "route.render");
	await Sentry.flush(100);
	expect(sent).toHaveLength(0);
});
