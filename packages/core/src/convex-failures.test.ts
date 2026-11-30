import { describe, expect, it, vi } from "vitest";
import {
	type ConvexCallClient,
	convexCallFailure,
	errorClass,
	reportConvexCallFailures,
	withholdConvexCallFailure,
} from "./convex-failures";

const SERVER = "[CONVEX M(sets:log)] [Request ID: 7f] Server Error";

describe("errorClass", () => {
	it.each([
		["Uncaught TypeError: x of undefined", "TypeError"],
		[`${SERVER}\nUncaught TypeError: jane@example.nl`, "TypeError"],
		[
			`${SERVER}\nArgumentValidationError: Value: "Kniebuiging 80 kg"`,
			"ArgumentValidationError",
		],
		[`${SERVER}\n  Called by client`, "Error"],
		["Uncaught SquatPlateauError: details", "Error"],
		["Uncaught Error: TypeError mentioned in the message", "Error"],
		["", "Error"],
	])("reads %j as %s", (text, expected) => {
		expect(errorClass(text)).toBe(expected);
	});
});

describe("convexCallFailure", () => {
	it("leaves an expected ConvexError out", () => {
		const refusal = Object.assign(new Error('{"code":"notFound"}'), {
			name: "ConvexError",
			data: { code: "notFound" },
		});
		expect(convexCallFailure(refusal, "routines:get", "query")).toBeNull();
	});

	it("leaves a dropped connection out", () => {
		const lost = new Error(
			"[CONVEX A(nutritionAi:estimate)] Connection lost while action was in flight\n  Called by client",
		);
		expect(
			convexCallFailure(lost, "nutritionAi:estimate", "action"),
		).toBeNull();
	});

	it("keeps only the function name, kind and error class", () => {
		expect(
			convexCallFailure(
				new Error(`${SERVER}\nUncaught TypeError: jane@example.nl`),
				"sets:log",
				"mutation",
			),
		).toEqual({ func: "sets:log", kind: "mutation", errorClass: "TypeError" });
	});
});

describe("withholdConvexCallFailure", () => {
	it("replaces the message and keeps the client stack", () => {
		const stacktrace = { frames: [{ filename: "app:///SetEditor.js" }] };
		const event = withholdConvexCallFailure(
			{
				tags: { app: "foundry-web" },
				exception: {
					values: [{ type: "Error", value: 'Value: "80 kg"', stacktrace }],
				},
			},
			{ func: "sets:update", kind: "mutation", errorClass: "Error" },
		);
		expect(JSON.stringify(event)).not.toContain("80 kg");
		expect(event).toEqual({
			level: "error",
			tags: { app: "foundry-web", func: "sets:update", func_type: "mutation" },
			fingerprint: ["convex-call-failure", "sets:update"],
			exception: {
				values: [
					{
						type: "ConvexCallFailed",
						value: "sets:update: Error (message withheld)",
						stacktrace,
						mechanism: { type: "convex.client", handled: true },
					},
				],
			},
		});
	});
});

describe("reportConvexCallFailures", () => {
	type Run = (...args: unknown[]) => Promise<unknown>;

	function client(outcome: () => Promise<unknown>) {
		const calls = {
			query: vi.fn(outcome),
			mutation: vi.fn(outcome),
			action: vi.fn(outcome),
		};
		const report = vi.fn();
		const target = { ...calls } as unknown as ConvexCallClient;
		reportConvexCallFailures(target, {
			functionName: (reference) => String(reference),
			report,
		});
		return { target, calls, report };
	}

	it.each(["query", "mutation", "action"] as const)(
		"reports a failed %s and still rejects with the same error",
		async (kind) => {
			const error = new Error("boom");
			const { target, calls, report } = client(() => Promise.reject(error));
			const run = target[kind] as unknown as Run;
			await expect(run("routines:get", { id: 1 })).rejects.toBe(error);
			expect(calls[kind]).toHaveBeenCalledWith("routines:get", { id: 1 });
			expect(report).toHaveBeenCalledWith(error, {
				func: "routines:get",
				kind,
				errorClass: "Error",
			});
		},
	);

	it("reports nothing for a success or an expected ConvexError", async () => {
		const ok = client(() => Promise.resolve("fine"));
		await expect(
			(ok.target.mutation as unknown as Run)("sets:log"),
		).resolves.toBe("fine");
		expect(ok.report).not.toHaveBeenCalled();

		const refusal = Object.assign(new Error("sessionEnded"), {
			name: "ConvexError",
		});
		const refused = client(() => Promise.reject(refusal));
		await expect(
			(refused.target.action as unknown as Run)("sessions:finish"),
		).rejects.toBe(refusal);
		expect(refused.report).not.toHaveBeenCalled();
	});

	it("never lets a throwing reporter reach the caller", async () => {
		const error = new Error("boom");
		const target = {
			query: () => Promise.reject(error),
			mutation: () => Promise.reject(error),
			action: () => Promise.reject(error),
		} as unknown as ConvexCallClient;
		reportConvexCallFailures(target, {
			functionName: () => "x:y",
			report: () => {
				throw new Error("sdk down");
			},
		});
		await expect((target.action as unknown as Run)()).rejects.toBe(error);
	});
});

describe("reportConvexCallFailures on the paths hooks and caches read", () => {
	type Read = () => unknown;

	/**
	 * A client that fails like Convex: a new error on every read, for the
	 * result's request ID. `read` makes a new watch each time, as `useQueries`
	 * does on every render.
	 */
	function watching(outcome: { requestId?: number; name?: string }) {
		const report = vi.fn();
		const target = {
			query: () => Promise.resolve(),
			mutation: () => Promise.resolve(),
			action: () => Promise.resolve(),
			watchQuery: () => ({
				localQueryResult: () => {
					if (outcome.requestId === undefined) return "routines";
					throw Object.assign(
						new Error(
							`[CONVEX Q(routines:list)] [Request ID: ${outcome.requestId}] Server Error\nUncaught TypeError: 80 kg`,
						),
						outcome.name ? { name: outcome.name } : {},
					);
				},
			}),
		} as unknown as ConvexCallClient;
		reportConvexCallFailures(target, {
			functionName: (reference) => String(reference),
			report,
		});
		const watchQuery = target.watchQuery as unknown as (r: string) => {
			localQueryResult: Read;
		};
		const read = (): unknown => {
			try {
				return watchQuery("routines:list").localQueryResult();
			} catch (error) {
				return error;
			}
		};
		return { read, report };
	}

	it("reports a failed result once across renders and new watches", () => {
		const outcome: { requestId?: number } = { requestId: 1 };
		const { read, report } = watching(outcome);
		const first = read();
		expect(first).toBeInstanceOf(Error);
		// The reported error object again, so a boundary counts it as sent.
		expect(read()).toBe(first);
		expect(read()).toBe(first);
		expect(report).toHaveBeenCalledTimes(1);
		expect(report.mock.calls[0]?.[0]).toBe(first);
		expect(report.mock.calls[0]?.[1]).toEqual({
			func: "routines:list",
			kind: "query",
			errorClass: "TypeError",
		});
		outcome.requestId = undefined;
		expect(read()).toBe("routines");
		// A failure after recovery is a new result with its own request ID.
		outcome.requestId = 2;
		expect(read()).not.toBe(first);
		expect(report).toHaveBeenCalledTimes(2);
	});

	it("leaves a watch's ConvexError out", () => {
		const { read, report } = watching({ requestId: 1, name: "ConvexError" });
		expect(read()).toBeInstanceOf(Error);
		expect(read()).toBeInstanceOf(Error);
		expect(report).not.toHaveBeenCalled();
	});

	it("keeps the same local failure of two functions apart", () => {
		const report = vi.fn();
		const target = {
			query: () => Promise.resolve(),
			mutation: () => Promise.resolve(),
			action: () => Promise.resolve(),
			// A local argument error names neither function nor request.
			watchQuery: () => ({
				localQueryResult: () => {
					throw new Error("Expected an object, got []");
				},
			}),
		} as unknown as ConvexCallClient;
		reportConvexCallFailures(target, {
			functionName: (reference) => String(reference),
			report,
		});
		const watchQuery = target.watchQuery as unknown as (r: string) => {
			localQueryResult: Read;
		};
		const read = (name: string): unknown => {
			try {
				return watchQuery(name).localQueryResult();
			} catch (error) {
				return error;
			}
		};
		const routines = read("routines:list");
		const diary = read("nutritionDiary:list");
		expect(diary).not.toBe(routines);
		expect(read("routines:list")).toBe(routines);
		expect(read("nutritionDiary:list")).toBe(diary);
		expect(report.mock.calls.map(([, failure]) => failure.func)).toEqual([
			"routines:list",
			"nutritionDiary:list",
		]);
	});

	it("reports a query that throws synchronously and rethrows it", () => {
		const error = new Error("cached failure");
		const report = vi.fn();
		const target = {
			query: () => {
				throw error;
			},
			mutation: () => Promise.resolve(),
			action: () => Promise.resolve(),
		} as unknown as ConvexCallClient;
		reportConvexCallFailures(target, {
			functionName: () => "routines:list",
			report,
		});
		expect(() => (target.query as unknown as () => unknown)()).toThrow(error);
		expect(report).toHaveBeenCalledWith(error, {
			func: "routines:list",
			kind: "query",
			errorClass: "Error",
		});
	});

	it("reports an ignored rejection instead of leaving it unhandled", async () => {
		const error = new Error("boom");
		const report = vi.fn();
		const unhandled = vi.fn();
		process.on("unhandledRejection", unhandled);
		const target = {
			query: () => Promise.reject(error),
			mutation: () => Promise.reject(error),
			action: () => Promise.reject(error),
		} as unknown as ConvexCallClient;
		reportConvexCallFailures(target, { functionName: () => "x:y", report });
		void (target.action as unknown as () => Promise<unknown>)();
		await new Promise((resolve) => setTimeout(resolve, 10));
		process.off("unhandledRejection", unhandled);
		expect(report).toHaveBeenCalledTimes(1);
		expect(unhandled).not.toHaveBeenCalled();
	});
});
