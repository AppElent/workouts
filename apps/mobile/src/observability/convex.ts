import { reportConvexCallFailures } from "@foundry/core";
import * as Sentry from "@sentry/react-native";
import type { ConvexReactClient } from "convex/react";
import { getFunctionName } from "convex/server";
import { noteChange } from "../convex/changes";
import { reportConvexCallFailure } from "./errors";

/**
 * Instrument the shared client: a span for each write, a note of each write
 * that succeeded (`convex/changes.ts`), and a privacy-safe report of every unexpected query, mutation or action failure, including one
 * the UI catches and only shows (APP-1053). `useMutation` and `useAction` call
 * through these methods.
 */
export function instrumentConvexClient(client: ConvexReactClient) {
	const mutation = client.mutation.bind(client);
	const action = client.action.bind(client);
	client.mutation = (reference, ...args) =>
		Sentry.startSpan(
			{ name: getFunctionName(reference), op: "convex.mutation" },
			async () => {
				const result = await mutation(reference, ...args);
				noteChange(getFunctionName(reference));
				return result;
			},
		);
	client.action = (reference, ...args) =>
		Sentry.startSpan(
			{ name: getFunctionName(reference), op: "convex.action" },
			async () => {
				const result = await action(reference, ...args);
				noteChange(getFunctionName(reference));
				return result;
			},
		);
	reportConvexCallFailures(client, {
		functionName: getFunctionName,
		report: reportConvexCallFailure,
	});
	if (__DEV__ && process.env.EXPO_PUBLIC_DEBUG_QUERIES === "1")
		logSubscriptions(client);
	return client;
}

/**
 * Development aid (`driver.sh up --debug-queries`): log every watcher start and
 * stop as `[convex-query] +/- name`. Identical watchers share one wire
 * subscription, so a query stays subscribed while any of its watchers is open.
 */
function logSubscriptions(client: ConvexReactClient) {
	const watch = client.watchQuery.bind(client);
	client.watchQuery = (reference, ...args) => {
		const watcher = watch(reference, ...args);
		const name = getFunctionName(reference);
		const onUpdate = watcher.onUpdate.bind(watcher);
		watcher.onUpdate = (callback) => {
			console.log(`[convex-query] + ${name}`);
			const stop = onUpdate(callback);
			return () => {
				console.log(`[convex-query] - ${name}`);
				stop();
			};
		};
		return watcher;
	};
}
