import {
	type ConvexCallFailure,
	isConvexError,
	withholdConvexCallFailure,
} from "@foundry/core";
import * as Sentry from "@sentry/react-native";

const reported = new WeakSet<Error>();

/**
 * Keep the original stack and avoid reporting the same caught error twice. An
 * expected `ConvexError` (a refusal the UI shows) is not reported (APP-1053).
 */
export function reportError(error: unknown, operation: string) {
	if (isConvexError(error)) return;
	const value = once(error);
	if (!value) return;
	Sentry.captureException(value, { tags: { operation, handled: true } });
	Sentry.logger.error("Mobile operation failed", { operation });
}

/**
 * Reports a failed Convex call as its function name and error class only
 * (APP-1053), also when the UI catches it and only shows an error state. The
 * error object counts as reported, and the SDK marks it as captured, so neither
 * an error boundary nor the global handler sends it again with its message.
 */
export function reportConvexCallFailure(
	error: unknown,
	failure: ConvexCallFailure,
) {
	const value = once(error);
	if (!value) return;
	Sentry.withScope((scope) => {
		scope.addEventProcessor((event) =>
			withholdConvexCallFailure(event, failure),
		);
		Sentry.captureException(value);
	});
	Sentry.logger.error("Mobile operation failed", { operation: failure.func });
}

/** The error to send, or `undefined` when this error object was already sent. */
function once(error: unknown): Error | undefined {
	if (!(error instanceof Error))
		return new Error("Operation failed with a non-Error value");
	if (reported.has(error)) return undefined;
	reported.add(error);
	return error;
}
