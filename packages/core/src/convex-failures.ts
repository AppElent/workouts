/**
 * What a failed Convex call may tell Sentry: the function's name and the
 * error's class, never its message, stack text or arguments. Convex puts
 * argument keys, IDs and rejected values in validation messages, and a thrown
 * message can hold workout or nutrition values anywhere. One shape for the
 * backend's failed crons and scheduled jobs (`convex/jobFailures.ts`,
 * APP-1032) and for the calls a client makes (APP-1053).
 *
 * Dependency-free: a client passes in `getFunctionName` and its own reporter,
 * and errors are read structurally rather than through `ConvexError`.
 */

/** Error classes named in a report; any other name could be app text. */
const KNOWN_ERRORS = new Set([
	"ArgumentValidationError",
	"ReturnsValidationError",
	"ConvexError",
	"TypeError",
	"RangeError",
	"ReferenceError",
	"SyntaxError",
]);

/**
 * The class of an error's text when it is a known one, else `Error`. Reads a
 * scheduled job's `Uncaught TypeError: …` and a client's
 * `[CONVEX M(fn)] [Request ID: …] Server Error\nUncaught TypeError: …` alike.
 */
export function errorClass(text: string): string {
	const body = text
		.replace(/^\[CONVEX [^\]]*\]\s*/, "")
		.replace(/^\[Request ID: [^\]]*\]\s*/, "")
		.replace(/^Server Error\s*/, "");
	const name = /^(?:Uncaught )?([A-Za-z]+)\b/.exec(body)?.[1] ?? "";
	return KNOWN_ERRORS.has(name) ? name : "Error";
}

export type ConvexCallKind = "query" | "mutation" | "action";

/** A client's failed Convex call, as much of it as may leave the device. */
export type ConvexCallFailure = {
	func: string;
	kind: ConvexCallKind;
	errorClass: string;
};

/** The client's own rejection of an action whose connection dropped. */
const CONNECTION_LOST = "Connection lost while action was in flight";

/** A refusal the server meant to send, which nobody needs to fix. */
export function isConvexError(error: unknown): boolean {
	return (
		typeof error === "object" &&
		error !== null &&
		(error as { name?: unknown }).name === "ConvexError"
	);
}

/**
 * The failure to report, or `null` for an expected one: a `ConvexError` is a
 * refusal the server meant to send (`notFound`, `sessionEnded`), which the UI
 * shows and nobody needs to fix, and a dropped connection fails an in-flight
 * action on the device (a phone going to the background), not the function.
 */
export function convexCallFailure(
	error: unknown,
	func: string,
	kind: ConvexCallKind,
): ConvexCallFailure | null {
	if (isConvexError(error)) return null;
	const text =
		error instanceof Error
			? error.message
			: typeof error === "string"
				? error
				: "";
	if (text.includes(CONNECTION_LOST)) return null;
	return { func, kind, errorClass: errorClass(text) };
}

/** The slice of a Sentry event `withholdConvexCallFailure` writes. */
export type ConvexFailureEvent = {
	level?: string;
	tags?: { [key: string]: unknown };
	fingerprint?: string[];
	exception?: {
		values?: {
			type?: string;
			value?: string;
			stacktrace?: unknown;
			mechanism?: unknown;
		}[];
	};
};

/**
 * Rewrites the event Sentry built from the caught error so it carries the
 * function name and error class only. The client-side stack stays: it names
 * the code that made the call, and holds no message text. Failures of one
 * function group into one Sentry issue.
 */
export function withholdConvexCallFailure<E extends ConvexFailureEvent>(
	event: E,
	failure: ConvexCallFailure,
): E {
	const original = event.exception?.values?.at(-1);
	return {
		...event,
		level: "error",
		tags: { ...event.tags, func: failure.func, func_type: failure.kind },
		fingerprint: ["convex-call-failure", failure.func],
		exception: {
			values: [
				{
					type: "ConvexCallFailed",
					value: `${failure.func}: ${failure.errorClass} (message withheld)`,
					...(original?.stacktrace ? { stacktrace: original.stacktrace } : {}),
					mechanism: { type: "convex.client", handled: true },
				},
			],
		},
	};
}

type Call = (reference: never, ...rest: never[]) => Promise<unknown>;

/** The slice of a query watch this module reads through. */
type Watch = { localQueryResult: () => unknown };
type WatchQuery = (reference: never, ...rest: never[]) => Watch;

/** The calls of a `ConvexReactClient` this module watches. */
export type ConvexCallClient = {
	query: Call;
	mutation: Call;
	action: Call;
	watchQuery?: WatchQuery;
};

type Options = {
	functionName: (reference: never) => string;
	report: (error: unknown, failure: ConvexCallFailure) => void;
};

const KINDS: readonly ConvexCallKind[] = ["query", "mutation", "action"];

/**
 * Makes every query, mutation and action the client runs report an unexpected
 * failure, including one the UI catches and only shows (a form's error state).
 * `useMutation` and `useAction` call through these methods, and `useQuery`,
 * `useQueries` and `useQuery_experimental` read through `watchQuery`. The
 * caller still gets the same rejection or throw; reporting never throws into
 * it.
 *
 * The report hangs off the returned promise, so a rejection the caller ignores
 * no longer reaches the unhandled-rejection handler: an unexpected one is
 * reported here instead, an expected one (a `ConvexError`) is dropped.
 */
export function reportConvexCallFailures(
	client: ConvexCallClient,
	options: Options,
): void {
	for (const kind of KINDS) {
		const call = client[kind].bind(client) as Call;
		client[kind] = ((reference: never, ...rest: never[]) => {
			let result: Promise<unknown>;
			try {
				result = call(reference, ...rest);
			} catch (error) {
				// `query` throws synchronously for a result already cached as failed.
				report(options, error, reference, kind);
				throw error;
			}
			result.catch((error: unknown) => report(options, error, reference, kind));
			return result;
		}) as Call;
	}
	if (client.watchQuery) {
		const watchQuery = client.watchQuery.bind(client) as WatchQuery;
		// A failed query result builds a new error on every read, hooks read it on
		// every render, and `useQueries` makes a new watch for each read. So the
		// client keeps the errors it reported, by function and error text (a
		// server failure's text carries the result's request ID; a local one,
		// such as a rejected argument, may not name the function), and rethrows the reported one: it is
		// sent once, and an error boundary that catches it later counts it as
		// reported. A failure after a recovery has a new request ID, so it is new.
		const reported = new Map<string, Error>();
		client.watchQuery = ((reference: never, ...rest: never[]) => {
			const watch = watchQuery(reference, ...rest);
			const read = watch.localQueryResult.bind(watch);
			watch.localQueryResult = () => {
				try {
					return read();
				} catch (error) {
					if (!(error instanceof Error) || isConvexError(error)) throw error;
					const key = `${nameOf(options, reference)}\n${error.name}\n${error.message}`;
					const earlier = reported.get(key);
					if (earlier) throw earlier;
					if (reported.size >= REMEMBERED_FAILURES)
						reported.delete(reported.keys().next().value as string);
					reported.set(key, error);
					report(options, error, reference, "query");
					throw error;
				}
			};
			return watch;
		}) as WatchQuery;
	}
}

/** The function's name, or `""` when it cannot be read. */
function nameOf(options: Options, reference: never): string {
	try {
		return options.functionName(reference);
	} catch {
		return "";
	}
}

/** Failed query results a client remembers, oldest dropped first. */
const REMEMBERED_FAILURES = 100;

function report(
	options: Options,
	error: unknown,
	reference: never,
	kind: ConvexCallKind,
) {
	try {
		const failure = convexCallFailure(
			error,
			options.functionName(reference),
			kind,
		);
		if (failure) options.report(error, failure);
	} catch {
		// Reporting must never break the call it watches.
	}
}
