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
