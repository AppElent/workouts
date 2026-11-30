import { reportConvexCallFailures } from "@foundry/core";
import * as Sentry from "@sentry/react";
import type { ConvexReactClient } from "convex/react";
import { getFunctionName } from "convex/server";
import { reportConvexCallFailure } from "./errors";

/**
 * Instrument the shared client: a span for each write, and a privacy-safe
 * report of every unexpected query, mutation or action failure, including one
 * the UI catches and only shows (APP-1053). `useMutation` and `useAction` call
 * through these methods.
 */
export function instrumentConvexClient(client: ConvexReactClient) {
	const mutation = client.mutation.bind(client);
	const action = client.action.bind(client);
	client.mutation = (reference, ...args) =>
		Sentry.startSpan(
			{ name: getFunctionName(reference), op: "convex.mutation" },
			() => mutation(reference, ...args),
		);
	client.action = (reference, ...args) =>
		Sentry.startSpan(
			{ name: getFunctionName(reference), op: "convex.action" },
			() => action(reference, ...args),
		);
	reportConvexCallFailures(client, {
		functionName: getFunctionName,
		report: reportConvexCallFailure,
	});
	return client;
}
