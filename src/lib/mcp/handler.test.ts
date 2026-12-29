import { api } from "@convex/_generated/api";
import schema from "@convex/schema";
import { NUTRIENT_KEYS } from "@foundry/core";
import { getShippedExercise } from "@foundry/core/exercises";
import { getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import { convexTest } from "convex-test";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import { createClerkTokenVerifier, type McpAccess } from "./auth";
import { type FoundryMcpOptions, handleFoundryMcpRequest } from "./handler";
import type { FoundryBackend } from "./tools/define";

const ORIGIN = "https://foundry.example";
const READ_WRITE = ["foundry:read", "foundry:write"];

type Call = { kind: "query" | "mutation"; name: string; args: unknown };

function fakeBackend(
	responses: Record<string, (args: never) => unknown> = {},
): FoundryBackend & { calls: Call[] } {
	const calls: Call[] = [];
	const run = (kind: Call["kind"]) => async (reference: never, args: never) => {
		const name = getFunctionName(reference);
		calls.push({ kind, name, args });
		const respond = responses[name];
		if (!respond) throw new Error(`unexpected call ${name}`);
		return respond(args);
	};
	return {
		calls,
		query: run("query") as FoundryBackend["query"],
		mutation: run("mutation") as FoundryBackend["mutation"],
	};
}

function options(
	backend: FoundryBackend,
	scopes: string[] = READ_WRITE,
	origin = ORIGIN,
): FoundryMcpOptions {
	return {
		issuer: "https://clerk.example",
		verifyToken: async (token, resource): Promise<McpAccess | undefined> =>
			token === "good" && resource === `${origin}/mcp`
				? {
						userId: "user_1",
						clientId: "client_1",
						scopes: new Set(scopes),
						token,
					}
				: undefined,
		createBackend: () => backend,
		fetchUserInfo: async () => ({
			name: "Ada Lovelace",
			email: "ada@example.com",
		}),
		now: () => new Date("2026-11-10T12:00:00Z"),
	};
}

function rpc(
	method: string,
	params?: unknown,
	init: { token?: string | null; origin?: string; url?: string } = {},
) {
	const headers = new Headers({
		accept: "application/json, text/event-stream",
		"content-type": "application/json",
	});
	const token = init.token === undefined ? "good" : init.token;
	if (token) headers.set("authorization", `Bearer ${token}`);
	if (init.origin) headers.set("origin", init.origin);
	return new Request(init.url ?? `${ORIGIN}/mcp`, {
		method: "POST",
		headers,
		body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
	});
}

async function result<T>(response: Response) {
	expect(response.status).toBe(200);
	return ((await response.json()) as { result: T }).result;
}

type ToolResult = {
	isError?: boolean;
	content: { text: string }[];
	structuredContent?: Record<string, unknown>;
};

/** SDK 2.x answers a tool that is not registered with -32602, not isError. */
async function rpcError(response: Response) {
	expect(response.status).toBe(200);
	return ((await response.json()) as { error?: { code: number } }).error;
}

async function callTool(
	backend: FoundryBackend,
	name: string,
	args: Record<string, unknown>,
	scopes?: string[],
) {
	return result<ToolResult>(
		await handleFoundryMcpRequest(
			rpc("tools/call", { name, arguments: args }),
			options(backend, scopes),
		),
	);
}

describe("Foundry MCP endpoint", () => {
	it("challenges unauthenticated requests with resource metadata", async () => {
		const response = await handleFoundryMcpRequest(
			rpc("initialize", {}, { token: null }),
			options(fakeBackend()),
		);
		expect(response.status).toBe(401);
		expect(response.headers.get("www-authenticate")).toContain(
			`resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`,
		);
	});

	it("rejects invalid and expired tokens as invalid_token", async () => {
		const response = await handleFoundryMcpRequest(
			rpc("tools/list", {}, { token: "expired" }),
			options(fakeBackend()),
		);
		expect(response.status).toBe(401);
		expect(response.headers.get("www-authenticate")).toContain(
			'error="invalid_token"',
		);
	});

	it("challenges a token without client_id like an invalid token", async () => {
		const issuer = "https://clerk.example";
		const { privateKey, publicKey } = await generateKeyPair("RS256");
		const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256" };
		const verifyToken = createClerkTokenVerifier(
			issuer,
			createLocalJWKSet({ keys: [jwk] }),
		);
		// A verified token for this resource that names no OAuth client, as a
		// session token would.
		const token = await new SignJWT({ scope: READ_WRITE.join(" ") })
			.setProtectedHeader({ alg: "RS256", kid: "k1" })
			.setIssuer(issuer)
			.setAudience(`${ORIGIN}/mcp`)
			.setSubject("user_1")
			.setIssuedAt()
			.setExpirationTime("1h")
			.sign(privateKey);
		const invalid = await handleFoundryMcpRequest(
			rpc("tools/list", {}, { token: "expired" }),
			options(fakeBackend()),
		);
		const response = await handleFoundryMcpRequest(
			rpc("tools/list", {}, { token }),
			{ ...options(fakeBackend()), verifyToken },
		);
		expect(response.status).toBe(401);
		expect(response.headers.get("www-authenticate")).toBe(
			invalid.headers.get("www-authenticate"),
		);
	});

	it("rejects tokens without a Foundry scope", async () => {
		const response = await handleFoundryMcpRequest(
			rpc("tools/list"),
			options(fakeBackend(), ["openid", "profile"]),
		);
		expect(response.status).toBe(403);
		expect(response.headers.get("www-authenticate")).toContain(
			'error="insufficient_scope"',
		);
	});

	it("rejects browser origins outside the allowlist", async () => {
		const response = await handleFoundryMcpRequest(
			rpc("tools/list", {}, { origin: "https://evil.example" }),
			options(fakeBackend()),
		);
		expect(response.status).toBe(403);
		const allowed = await handleFoundryMcpRequest(
			rpc("tools/list", {}, { origin: "https://claude.ai" }),
			options(fakeBackend()),
		);
		expect(allowed.headers.get("access-control-allow-origin")).toBe(
			"https://claude.ai",
		);
	});

	it("answers GET with 405 because the server is stateless", async () => {
		const response = await handleFoundryMcpRequest(
			new Request(`${ORIGIN}/mcp`, {
				headers: { authorization: "Bearer good" },
			}),
			options(fakeBackend()),
		);
		expect(response.status).toBe(405);
	});

	it("initializes with instructions", async () => {
		const init = await result<{
			serverInfo: { name: string };
			instructions: string;
		}>(
			await handleFoundryMcpRequest(
				rpc("initialize", {
					protocolVersion: "2025-11-25",
					capabilities: {},
					clientInfo: { name: "vitest", version: "1.0.0" },
				}),
				options(fakeBackend()),
			),
		);
		expect(init.serverInfo.name).toBe("foundry");
		expect(init.instructions).toContain("idempotencyKey");
	});

	it("lists only read tools for a read-only grant", async () => {
		const list = async (scopes: string[]) =>
			(
				await result<{
					tools: {
						name: string;
						annotations: { readOnlyHint: boolean; destructiveHint?: boolean };
					}[];
				}>(
					await handleFoundryMcpRequest(
						rpc("tools/list"),
						options(fakeBackend(), scopes),
					),
				)
			).tools;
		const readOnly = await list(["foundry:read"]);
		expect(readOnly.length).toBeGreaterThan(10);
		expect(readOnly.every((tool) => tool.annotations.readOnlyHint)).toBe(true);
		const all = await list(READ_WRITE);
		const names = all.map((tool) => tool.name);
		expect(names).toEqual(
			expect.arrayContaining(["log_set", "log_food", "log_run_or_ride"]),
		);
		const writes = all.filter((tool) => !tool.annotations.readOnlyHint);
		expect(
			writes.every(
				(tool) =>
					tool.annotations.destructiveHint === (tool.name === "update_combo"),
			),
		).toBe(true);
		expect(names.some((name) => /delete|remove/.test(name))).toBe(false);
	});

	it("refuses a write tool the grant does not include", async () => {
		const error = await rpcError(
			await handleFoundryMcpRequest(
				rpc("tools/call", { name: "log_set", arguments: {} }),
				options(fakeBackend(), ["foundry:read"]),
			),
		);
		expect(error?.code).toBe(-32602);
	});

	it("reports invalid arguments without calling Convex", async () => {
		const backend = fakeBackend();
		const call = await callTool(backend, "log_set", { reps: -1 });
		expect(call.isError).toBe(true);
		expect(backend.calls).toHaveLength(0);
	});

	it("rejects unconfirmed card writes and oversized IDs before reaching Convex", async () => {
		const backend = fakeBackend();
		const row = {
			foodId: "shipped:banana",
			quantity: 1,
			servingIndex: 0,
			idempotencyKey: "review-key-1",
		};
		const input = { date: "2026-12-23", meal: "lunch", items: [row] };
		for (const args of [
			input,
			{ ...input, confirmed: false },
			{
				...input,
				confirmed: true,
				items: [{ ...row, foodId: "x".repeat(513) }],
			},
		]) {
			expect((await callTool(backend, "save_food_review", args)).isError).toBe(
				true,
			);
		}
		expect(backend.calls).toHaveLength(0);
	});
	it("returns the current user", async () => {
		const call = await callTool(fakeBackend(), "get_current_user", {});
		expect(call.structuredContent).toMatchObject({
			userId: "user_1",
			name: "Ada Lovelace",
			email: "ada@example.com",
			serverTime: "2026-11-10T12:00:00.000Z",
		});
	});

	it("lists exercises from the catalog and personal exercises", async () => {
		const backend = fakeBackend({
			"exercises:listPersonal": () => ({
				page: [
					{
						_id: "ex_personal",
						name: "Zercher Carry",
						muscleGroups: ["core"],
						category: "compound",
						equipment: "barbell",
						isDefault: false,
					},
				],
				isDone: true,
				continueCursor: "",
			}),
		});
		const call = await callTool(backend, "list_exercises", {
			query: "zercher carry",
		});
		expect(call.structuredContent?.exercises).toEqual([
			expect.objectContaining({ id: "ex_personal", personal: true }),
		]);
	});

	it("logs a set with a namespaced operation ID", async () => {
		const backend = fakeBackend({
			"workoutSessions:getById": () => ({
				_id: "session_1",
				status: "active",
				startTime: Date.parse("2026-11-10T11:30:00Z"),
			}),
			"sets:add": () => "set_1",
		});
		const call = await callTool(backend, "log_set", {
			idempotencyKey: "key-12345",
			sessionId: "session_1",
			exerciseId: "back-squat",
			setNumber: 1,
			reps: 5,
			weight: 100,
			unit: "kg",
		});
		expect(call.structuredContent).toEqual({ setId: "set_1" });
		expect(backend.calls[1]).toMatchObject({
			kind: "mutation",
			name: "sets:add",
			args: { operationId: "mcp:key-12345", setType: "working" },
		});
	});

	it("round-trips a set's note", async () => {
		const set: Record<string, unknown> = {
			_id: "set_1",
			exerciseId: "back-squat",
			setNumber: 1,
			reps: 5,
			weight: 100,
			unit: "kg",
			setType: "working",
			loggedAt: Date.parse("2026-11-10T11:40:00Z"),
		};
		const backend = fakeBackend({
			"workoutSessions:getById": () => ({
				_id: "session_1",
				status: "active",
				startTime: Date.parse("2026-11-10T11:30:00Z"),
				exercises: [],
			}),
			"sets:listForSession": () => [set],
			"exercises:getHistory": () => [set],
			"sets:add": ({ notes }: { notes?: string }) => {
				set.notes = notes;
				return "set_1";
			},
			"sets:update": ({ notes }: { notes?: string }) => {
				set.notes = notes;
				return null;
			},
		});
		const log = (notes: string) =>
			callTool(backend, "log_set", {
				idempotencyKey: "key-12345",
				sessionId: "session_1",
				exerciseId: "back-squat",
				setNumber: 1,
				reps: 5,
				weight: 100,
				unit: "kg",
				notes,
			});
		expect((await log("a".repeat(501))).isError).toBe(true);
		await log(" narrow grip ");
		const session = await callTool(backend, "get_strength_session", {
			sessionId: "session_1",
		});
		expect(JSON.stringify(session.structuredContent)).toContain(
			'"notes":"narrow grip"',
		);
		const history = await callTool(backend, "get_exercise_history", {
			exerciseId: "back-squat",
		});
		expect(JSON.stringify(history.structuredContent)).toContain(
			'"notes":"narrow grip"',
		);
		await callTool(backend, "update_set", { setId: "set_1", notes: "" });
		expect(backend.calls.at(-1)).toMatchObject({
			name: "sets:update",
			args: { notes: "" },
		});
		await callTool(backend, "update_set", { setId: "set_1", reps: 6 });
		expect(backend.calls.at(-1)?.args).not.toHaveProperty("notes");
	});

	it("returns the active session instead of starting a second one", async () => {
		const session = {
			_id: "session_1",
			status: "active",
			startTime: 0,
			exercises: [],
		};
		const backend = fakeBackend({
			"workoutSessions:getActive": () => session,
			"workoutSessions:getById": () => session,
			"sets:listForSession": () => [],
		});
		const call = await callTool(backend, "start_strength_session", {});
		expect(call.structuredContent).toMatchObject({ alreadyActive: true });
		expect(backend.calls.some((c) => c.kind === "mutation")).toBe(false);
	});

	it("creates a personal exercise once per name", async () => {
		const backend = fakeBackend({
			"exercises:ensurePersonal": () => ({ id: "ex_sled", created: false }),
			"exercises:getById": () => ({
				_id: "ex_sled",
				name: "Sled Push",
				muscleGroups: ["quads"],
				category: "compound",
				equipment: "other",
				isDefault: false,
			}),
		});
		const call = await callTool(backend, "create_exercise", {
			name: " Sled Push ",
			muscleGroups: ["quads"],
			equipment: "other",
			category: "compound",
		});
		expect(call.structuredContent).toEqual({
			created: false,
			exercise: expect.objectContaining({
				id: "ex_sled",
				measure: "reps",
				personal: true,
			}),
		});
		expect(backend.calls[0]).toMatchObject({
			kind: "mutation",
			name: "exercises:ensurePersonal",
			args: { name: "Sled Push" },
		});
	});

	it("creates a personal exercise measured in seconds", async () => {
		const backend = fakeBackend({
			"exercises:ensurePersonal": () => ({ id: "ex_hold", created: true }),
			"exercises:getById": () => ({
				_id: "ex_hold",
				name: "Side plank",
				muscleGroups: ["core"],
				category: "isolation",
				equipment: "bodyweight",
				measure: "seconds",
				isDefault: false,
			}),
		});
		const call = await callTool(backend, "create_exercise", {
			name: "Side plank",
			muscleGroups: ["core"],
			equipment: "bodyweight",
			category: "isolation",
			measure: "seconds",
		});
		expect(call.structuredContent).toMatchObject({
			exercise: { id: "ex_hold", measure: "seconds" },
		});
		expect(backend.calls[0]).toMatchObject({ args: { measure: "seconds" } });
	});

	describe("create_routine", () => {
		const input = {
			idempotencyKey: "routine-key-1",
			name: " Push day ",
			exercises: [
				{
					exerciseId: SQUAT,
					defaultSets: 3,
					defaultReps: 8,
					defaultWeight: 60,
				},
			],
		};
		const backendWith = (stored: () => object[]) =>
			fakeBackend({
				"routines:create": () => "routine_1",
				"routines:list": stored,
				"exercises:listPersonal": () => ({
					page: [],
					isDone: true,
					continueCursor: "",
				}),
			});
		const saved = {
			_id: "routine_1",
			_creationTime: 1,
			userId: "user_1",
			name: "Push day",
			exercises: [
				{
					...input.exercises[0],
					exerciseName: getShippedExercise(SQUAT)?.name,
				},
			],
		};

		it("saves a Routine and returns it as list_routines does", async () => {
			const backend = backendWith(() => [saved]);
			const call = await callTool(backend, "create_routine", input);
			expect(call.isError).toBeUndefined();
			expect(backend.calls[0]).toEqual({
				kind: "mutation",
				name: "routines:create",
				args: {
					operationId: "mcp:routine-key-1",
					name: "Push day",
					exercises: input.exercises,
				},
			});
			const listed = await callTool(backend, "list_routines", {});
			expect(listed.structuredContent?.routines).toEqual([
				call.structuredContent?.routine,
			]);
		});

		it.each([
			[
				"edited",
				[
					{
						...saved,
						name: "Renamed",
						exercises: [{ ...saved.exercises[0], defaultSets: 4 }],
					},
				],
			],
			["deleted", []],
		])(
			"replays the first result when the Routine was %s since",
			async (_, after) => {
				let stored: object[] = [saved];
				const backend = backendWith(() => stored);
				const first = await callTool(backend, "create_routine", input);
				stored = after;
				const retry = await callTool(backend, "create_routine", input);
				expect(retry.isError).toBeUndefined();
				expect(retry.structuredContent).toEqual(first.structuredContent);
				const writes = backend.calls.filter((c) => c.kind === "mutation");
				expect(writes).toHaveLength(2);
				expect(writes[1]).toEqual(writes[0]);
			},
		);

		it("refuses a repeated Exercise without calling Convex", async () => {
			const backend = fakeBackend();
			const call = await callTool(backend, "create_routine", {
				...input,
				exercises: [
					input.exercises[0],
					{ ...input.exercises[0], defaultReps: 5 },
				],
			});
			expect(call.isError).toBe(true);
			expect(call.content[0]?.text).toContain("more than once");
			expect(backend.calls).toHaveLength(0);
		});

		it.each([
			["no key", { idempotencyKey: undefined }],
			["blank name", { name: "  " }],
			["too long a name", { name: "a".repeat(101) }],
			["no exercises", { exercises: [] }],
			[
				"too many exercises",
				{ exercises: Array(101).fill(input.exercises[0]) },
			],
			...(
				[
					["zero sets", { defaultSets: 0 }],
					["fractional sets", { defaultSets: 1.5 }],
					["too many sets", { defaultSets: 101 }],
					["zero reps", { defaultReps: 0 }],
					["too many reps", { defaultReps: 1001 }],
					["too much weight", { defaultWeight: 2001 }],
					["negative weight", { defaultWeight: -1 }],
					["empty exercise ID", { exerciseId: "" }],
				] as const
			).map(
				([label, change]) =>
					[label, { exercises: [{ ...input.exercises[0], ...change }] }] as [
						string,
						object,
					],
			),
		] as [string, object][])(
			"refuses %s without calling Convex",
			async (_, change) => {
				const backend = fakeBackend();
				const call = await callTool(backend, "create_routine", {
					...input,
					...change,
				});
				expect(call.isError).toBe(true);
				expect(backend.calls).toHaveLength(0);
			},
		);

		it("explains an unknown or foreign Exercise", async () => {
			const backend = fakeBackend({
				"routines:create": () => {
					throw new ConvexError({ code: "notFound", field: "exerciseId" });
				},
			});
			const call = await callTool(backend, "create_routine", input);
			expect(call.isError).toBe(true);
			expect(call.content[0]?.text).toContain("list_exercises");
		});

		it("is not callable with a read-only grant", async () => {
			const backend = fakeBackend();
			const error = await rpcError(
				await handleFoundryMcpRequest(
					rpc("tools/call", { name: "create_routine", arguments: input }),
					options(backend, ["foundry:read"]),
				),
			);
			expect(error?.code).toBe(-32602);
			expect(backend.calls).toHaveLength(0);
		});
	});

	describe("a strength session logged afterwards", () => {
		const yesterday = "2026-11-09T18:00:00+01:00";
		const startTime = Date.parse(yesterday);
		const past = {
			_id: "session_past",
			status: "active",
			startTime,
			exercises: [],
		};

		it("starts at the given time and refuses future times", async () => {
			const backend = fakeBackend({
				"workoutSessions:getActive": () => null,
				"workoutSessions:create": () => "session_past",
				"workoutSessions:getById": () => past,
				"sets:listForSession": () => [],
			});
			const call = await callTool(backend, "start_strength_session", {
				startedAt: yesterday,
			});
			expect(call.structuredContent).toMatchObject({
				alreadyActive: false,
				session: { startedAt: "2026-11-09T17:00:00.000Z" },
			});
			expect(
				backend.calls.find((c) => c.name === "workoutSessions:create")?.args,
			).toEqual({ startTime });

			const future = await callTool(fakeBackend(), "start_strength_session", {
				startedAt: "2026-11-10T13:00:00Z",
			});
			expect(future.isError).toBe(true);
			expect(future.content[0]?.text).toContain("future");
		});

		it("returns the same past session on retry but refuses one beside another active session", async () => {
			const backend = fakeBackend({
				"workoutSessions:getActive": () => past,
				"workoutSessions:getById": () => past,
				"sets:listForSession": () => [],
				"workoutSessions:create": () => {
					throw new ConvexError({ code: "activeSessionExists" });
				},
			});
			const retry = await callTool(backend, "start_strength_session", {
				startedAt: yesterday,
			});
			expect(retry.structuredContent).toMatchObject({ alreadyActive: true });
			expect(backend.calls.some((c) => c.kind === "mutation")).toBe(false);
			const other = await callTool(backend, "start_strength_session", {
				startedAt: "2026-11-08T18:00:00+01:00",
			});
			expect(other.isError).toBe(true);
			expect(other.content[0]?.text).toContain("finish_strength_session");
		});

		it("needs loggedAt and endedAt, and passes them through", async () => {
			const backend = fakeBackend({
				"workoutSessions:getById": () => past,
				"sets:listForSession": () => [],
				"sets:add": () => "set_1",
				"workoutSessions:finish": () => null,
			});
			const set = {
				idempotencyKey: "past-key-1",
				sessionId: "session_past",
				exerciseId: "back-squat",
				setNumber: 1,
				reps: 5,
				weight: 100,
				unit: "kg",
			};
			const missing = await callTool(backend, "log_set", set);
			expect(missing.isError).toBe(true);
			expect(missing.content[0]?.text).toContain("loggedAt");
			const early = await callTool(backend, "log_set", {
				...set,
				loggedAt: "2026-11-09T16:00:00Z",
			});
			expect(early.content[0]?.text).toContain("before the Strength Session");
			const logged = await callTool(backend, "log_set", {
				...set,
				loggedAt: "2026-11-09T18:10:00+01:00",
			});
			expect(logged.isError).toBeUndefined();
			expect(
				backend.calls.find((c) => c.name === "sets:add")?.args,
			).toMatchObject({ loggedAt: startTime + 10 * 60_000 });

			const unended = await callTool(backend, "finish_strength_session", {
				sessionId: "session_past",
			});
			expect(unended.content[0]?.text).toContain("endedAt");
			await callTool(backend, "finish_strength_session", {
				sessionId: "session_past",
				endedAt: "2026-11-09T19:00:00+01:00",
			});
			expect(
				backend.calls.find((c) => c.name === "workoutSessions:finish")?.args,
			).toEqual({ id: "session_past", endTime: startTime + 60 * 60_000 });
		});
	});

	describe("planned sets", () => {
		const session = {
			_id: "session_1",
			status: "active",
			startTime: 0,
			exercises: [],
		};

		it("plans loads and percentages of the 1RM for an exercise", async () => {
			const plan = {
				exerciseId: SQUAT,
				plannedSets: [{ reps: 5, weight: 105, unit: "kg" }],
				oneRepMax: { value: 141, unit: "kg", kind: "manual" },
			};
			const backend = fakeBackend({
				"workoutSessions:planExercise": () => plan,
				"workoutSessions:getById": () => session,
				"sets:listForSession": () => [],
			});
			const call = await callTool(backend, "add_exercise_to_session", {
				sessionId: "session_1",
				exerciseId: SQUAT,
				plannedSets: [{ reps: 5, percentOfOneRepMax: 75 }],
			});
			expect(call.structuredContent?.plan).toEqual(plan);
			expect(backend.calls[0]).toMatchObject({
				kind: "mutation",
				name: "workoutSessions:planExercise",
				args: {
					sessionId: "session_1",
					exerciseId: SQUAT,
					unit: "kg",
					plannedSets: [{ reps: 5, percentOfOneRepMax: 75 }],
				},
			});
		});

		it("explains a missing 1RM and needs exactly one load per target", async () => {
			const backend = fakeBackend({
				"workoutSessions:planExercise": () => {
					throw new ConvexError({ code: "unavailable", field: "oneRepMax" });
				},
			});
			const missing = await callTool(backend, "add_exercise_to_session", {
				sessionId: "session_1",
				exerciseId: SQUAT,
				plannedSets: [{ reps: 5, percentOfOneRepMax: 75 }],
			});
			expect(missing.isError).toBe(true);
			expect(missing.content[0]?.text).toContain("record_one_rep_max");

			const both = await callTool(fakeBackend(), "add_exercise_to_session", {
				sessionId: "session_1",
				exerciseId: SQUAT,
				plannedSets: [{ reps: 5, weight: 60, percentOfOneRepMax: 75 }],
			});
			expect(both.content[0]?.text).toContain("exactly one");
		});
	});

	it("logs a shipped food as a diary snapshot for the caller", async () => {
		const backend = fakeBackend({
			"nutritionLibrary:browse": () => ({
				page: [],
				isDone: true,
				continueCursor: "",
			}),
			"nutritionDiary:applyOperation": () => ({
				entryIds: ["entry_1"],
				clientEntryIds: ["mcp:food-key-1"],
			}),
			"nutritionDiary:day": () => ({
				date: "2026-11-10",
				entries: [],
				totals: macroTotals(0, 0),
				revision: 1,
			}),
		});
		const search = await callTool(backend, "search_foods", {
			query: "banana",
			limit: 1,
		});
		const [food] = (search.structuredContent?.foods ?? []) as {
			foodId: string;
			servings: { servingIndex: number }[];
		}[];
		expect(food.foodId).toBe("shipped:banana");
		const call = await callTool(backend, "log_food", {
			idempotencyKey: "food-key-1",
			date: "2026-11-10",
			meal: "breakfast",
			foodId: food.foodId,
			servingIndex: food.servings[0].servingIndex,
			quantity: 1,
		});
		expect(call.isError).toBeUndefined();
		const write = backend.calls.find(
			(c) => c.name === "nutritionDiary:applyOperation",
		);
		expect(write?.args).toMatchObject({
			operationId: "mcp:food-key-1",
			expectedSubject: "user_1",
			operation: {
				kind: "create",
				entry: {
					date: "2026-11-10",
					meal: "breakfast",
					clientEntryId: "mcp:food-key-1",
					provenance: { source: "shipped" },
				},
			},
		});
	});

	it("hides internal errors but keeps domain messages", async () => {
		const failing = fakeBackend({
			"bodyMetrics:list": () => {
				throw new Error("db exploded: secret detail");
			},
		});
		const call = await callTool(failing, "list_body_metrics", {});
		expect(call.isError).toBe(true);
		expect(call.content[0]?.text).toBe("The Foundry tool failed.");
	});

	it("explains coded Convex refusals in English", async () => {
		const refusing = (data: unknown) =>
			fakeBackend({
				"bodyMetrics:list": () => {
					throw new ConvexError(data as never);
				},
			});
		const text = async (data: unknown) =>
			(await callTool(refusing(data), "list_body_metrics", {})).content[0]
				?.text;
		expect(await text({ code: "tooLarge", field: "weight" })).toBe(
			"Foundry refused this: tooLarge (weight).",
		);
		expect(await text({ code: "sessionEnded" })).toBe(
			"This activity has already ended.",
		);
		expect(
			await text({
				code: "readOnly",
				message: "This connected app has read-only access to Foundry.",
			}),
		).toBe("This connected app has read-only access to Foundry.");
	});

	it("finishes a session with unlogged targets only once confirmed", async () => {
		const backend = fakeBackend({
			"workoutSessions:getById": () => ({
				_id: "session_1",
				status: "active",
				startTime: Date.parse("2026-11-10T11:00:00Z"),
				exercises: [{ exerciseId: "squat", plannedSets: [{}, {}] }],
			}),
			"sets:listForSession": () => [{ _id: "set_1", exerciseId: "squat" }],
			"workoutSessions:finish": () => null,
		});
		const refused = await callTool(backend, "finish_strength_session", {
			sessionId: "session_1",
		});
		expect(refused.isError).toBe(true);
		expect(refused.content[0]?.text).toContain("discardUnfinished");
		expect(backend.calls.some((c) => c.kind === "mutation")).toBe(false);

		const done = await callTool(backend, "finish_strength_session", {
			sessionId: "session_1",
			discardUnfinished: true,
		});
		expect(done.isError).toBeUndefined();
		expect(
			backend.calls.filter((c) => c.name === "workoutSessions:finish"),
		).toHaveLength(1);
	});

	it("treats finishing a completed session with unlogged targets as a retry", async () => {
		const backend = fakeBackend({
			"workoutSessions:getById": () => ({
				_id: "session_1",
				status: "completed",
				startTime: Date.parse("2026-11-10T11:00:00Z"),
				exercises: [{ exerciseId: "squat", plannedSets: [{}, {}] }],
			}),
			"sets:listForSession": () => [{ _id: "set_1", exerciseId: "squat" }],
			"workoutSessions:finish": () => null,
		});
		const again = await callTool(backend, "finish_strength_session", {
			sessionId: "session_1",
		});
		expect(again.isError).toBeUndefined();
	});
});

describe("get_rotation", () => {
	const routines = [
		{ _id: "push", name: "Push A", exercises: [] },
		{ _id: "pull", name: "Pull A", exercises: [] },
	];

	it("returns the order and the next routine with its top set", async () => {
		const topSet = {
			exerciseName: "Bench press",
			weight: 62.5,
			unit: "kg",
			reps: 8,
			timed: false,
			bodyweight: false,
			suggested: true,
		};
		const backend = fakeBackend({
			"rotation:get": () => ({
				routineIds: ["push", "pull", "push"],
				nextIndex: 1,
				next: { routineId: "pull", name: "Pull A", topSet },
			}),
			"routines:list": () => routines,
		});
		const call = await callTool(backend, "get_rotation", {}, ["foundry:read"]);
		expect(call.isError).toBeUndefined();
		expect(call.structuredContent).toEqual({
			rotation: {
				order: [
					{ position: 1, routineId: "push", name: "Push A", next: false },
					{ position: 2, routineId: "pull", name: "Pull A", next: true },
					{ position: 3, routineId: "push", name: "Push A", next: false },
				],
				next: { position: 2, of: 3, routineId: "pull", name: "Pull A", topSet },
			},
		});
	});

	it("returns null without a rotation", async () => {
		const backend = fakeBackend({
			"rotation:get": () => null,
			"routines:list": () => routines,
		});
		const call = await callTool(backend, "get_rotation", {}, ["foundry:read"]);
		expect(call.structuredContent).toEqual({ rotation: null });
	});
});

const EXISTING_TOOLS = [
	"get_current_user",
	"list_activities",
	"get_run_or_ride",
	"log_run_or_ride",
	"update_run_or_ride",
	"list_body_metrics",
	"log_body_metrics",
	"list_wods",
	"get_wod_results",
	"log_wod_result",
	"list_exercises",
	"create_exercise",
	"create_routine",
	"get_exercise_history",
	"get_exercise_volume",
	"list_one_rep_maxes",
	"list_routines",
	"get_rotation",
	"get_active_strength_session",
	"get_strength_session",
	"start_strength_session",
	"add_exercise_to_session",
	"log_set",
	"update_set",
	"finish_strength_session",
	"record_one_rep_max",
	"get_nutrition_day",
	"get_nutrition_week",
	"get_nutrition_goals",
	"search_foods",
	"list_combos",
	"create_combo",
	"log_combo",
	"update_combo",
	"save_food_review",
	"log_food",
	"log_custom_food",
	"update_diary_entry",
];
const VIEW_TOOLS = {
	open_foundry: "ui://foundry/home",
	show_week_overview: "ui://foundry/week-overview",
	review_food_log: "ui://foundry/food-log",
	show_exercise_progress: "ui://foundry/exercise-progress",
};
const SQUAT = "shipped:exercise:barbell-back-squat";

type ListedTool = {
	name: string;
	title?: string;
	inputSchema: { required?: string[] };
	annotations: { readOnlyHint: boolean };
	_meta?: {
		ui?: { resourceUri?: string };
		"ui/resourceUri"?: string;
		"openai/ui"?: { entrypoints?: { type: string }[] };
	};
};

async function listTools(scopes: string[]) {
	return (
		await result<{ tools: ListedTool[] }>(
			await handleFoundryMcpRequest(
				rpc("tools/list"),
				options(fakeBackend(), scopes),
			),
		)
	).tools;
}

function total(amount: number) {
	return {
		amount,
		entryCount: 1,
		valueCount: 1,
		traceCount: 0,
		absentCount: 0,
		incomplete: false,
		qualified: false,
	};
}

function macroTotals(energy: number, protein: number) {
	return {
		energy: total(energy),
		protein: total(protein),
		carbs: total(100),
		fat: total(50),
		saturatedFat: total(10),
		fibre: total(20),
		sugars: total(30),
		salt: total(4),
	};
}

const GOALS = {
	goals: [
		{ nutrient: "energy", direction: "max", target: 2200 },
		{ nutrient: "protein", direction: "min", target: 150 },
		{ nutrient: "salt", direction: "max", target: 6 },
	],
	basis: "effective",
	effectiveFrom: "2026-01-01",
	nextEffectiveFrom: null,
	displayOrder: [],
};

describe("Foundry MCP views", () => {
	it("keeps the existing tools and adds the view tools", async () => {
		const tools = await listTools(READ_WRITE);
		expect(tools.map((tool) => tool.name).sort()).toEqual(
			[...EXISTING_TOOLS, ...Object.keys(VIEW_TOOLS)].sort(),
		);
		for (const tool of tools) {
			const view = VIEW_TOOLS[tool.name as keyof typeof VIEW_TOOLS];
			if (view) {
				expect(tool._meta?.ui?.resourceUri).toBe(view);
				expect(tool._meta?.["ui/resourceUri"]).toBe(view);
				expect(tool.annotations.readOnlyHint).toBe(true);
				// Only open_foundry is an app the user opens from Claude.
				expect(tool._meta?.["openai/ui"] !== undefined).toBe(
					tool.name === "open_foundry",
				);
			} else if (tool.name === "save_food_review") {
				expect(tool._meta).toEqual({ ui: { visibility: ["app"] } });
				expect(tool.annotations.readOnlyHint).toBe(false);
			} else {
				expect(tool._meta).toBeUndefined();
			}
		}
	});

	it("lists one HTML resource per view", async () => {
		const list = await result<{
			resources: { uri: string; mimeType: string }[];
		}>(
			await handleFoundryMcpRequest(
				rpc("resources/list"),
				options(fakeBackend()),
			),
		);
		const views = list.resources.filter((resource) =>
			resource.uri.startsWith("ui://"),
		);
		expect(views).toEqual(
			Object.values(VIEW_TOOLS).map((uri) =>
				expect.objectContaining({ uri, mimeType: "text/html;profile=mcp-app" }),
			),
		);
	});

	it.each([
		["https://foundry.appelent.nl", "cd102ab69774fc367e455454bd4eb467"],
		[
			"https://foundry-dev.appelent.workers.dev",
			"4910b2fc43b2d6c7d812fb4c42e04de7",
		],
	])(
		"serves a self-contained view with Claude's domain for %s",
		async (origin, hash) => {
			const read = await result<{
				contents: {
					uri: string;
					mimeType: string;
					text: string;
					_meta: { ui: { domain: string; csp?: unknown } };
				}[];
			}>(
				await handleFoundryMcpRequest(
					rpc(
						"resources/read",
						{ uri: "ui://foundry/week-overview" },
						{ url: `${origin}/mcp` },
					),
					options(fakeBackend(), READ_WRITE, origin),
				),
			);
			const [content] = read.contents;
			expect(content.mimeType).toBe("text/html;profile=mcp-app");
			expect(content._meta.ui.domain).toBe(`${hash}.claudemcpcontent.com`);
			expect(content._meta.ui.csp).toBeUndefined();
			expect(content.text).toMatch(/^<!doctype html>/);
			expect(content.text).toContain('data-view="week-overview"');
			// Everything is inline: no scripts, styles, fonts, or images from elsewhere.
			// The inline script is left out: React's dev warnings mention `<link>`.
			const markup = content.text.replace(
				/(<script type="module">)[\s\S]*?(<\/script>)/,
				"$1$2",
			);
			expect(markup).toContain('<script type="module"></script>');
			expect(markup).not.toMatch(
				/<script[^>]+src=|<link\b|@import|url\(\s*["']?https?:/i,
			);
		},
	);

	it("lists open_foundry as a global entry point Claude can open from the sidebar", async () => {
		const tool = (await listTools(["foundry:read"])).find(
			(entry) => entry.name === "open_foundry",
		);
		expect(tool?._meta).toEqual({
			ui: { resourceUri: "ui://foundry/home" },
			"ui/resourceUri": "ui://foundry/home",
			"openai/ui": { entrypoints: [{ type: "global" }] },
		});
		// Claude lists an entry point only with these; it opens it with `{}`.
		expect(tool?.title).toBe("Open Foundry");
		expect(tool?.title?.length).toBeLessThanOrEqual(60);
		expect(tool?.title).not.toMatch(/claude|anthropic/i);
		expect(tool?.name).not.toMatch(/__|\.\.|\._|_\./);
		expect(tool?.inputSchema.required ?? []).toEqual([]);
	});

	it("asks Claude to move only the week overview out of the conversation", async () => {
		const read = async (uri: string) =>
			(
				await result<{
					contents: { _meta: { ui: { preferredDisplayMode?: string } } }[];
				}>(
					await handleFoundryMcpRequest(
						rpc("resources/read", { uri }),
						options(fakeBackend()),
					),
				)
			).contents[0]._meta.ui.preferredDisplayMode;
		expect(await read("ui://foundry/week-overview")).toBe("fullscreen");
		for (const uri of [
			"ui://foundry/home",
			"ui://foundry/food-log",
			"ui://foundry/exercise-progress",
		])
			expect(await read(uri)).toBeUndefined();
	});

	it("opens Foundry home with today, the latest session, and this week", async () => {
		const backend = fakeBackend({
			"workoutSessions:getActive": () => null,
			"activities:list": (args: { sport?: string }) =>
				args.sport === "strength"
					? {
							items: [
								{
									id: "session_1",
									sport: "strength",
									occurredAt: Date.parse("2026-11-09T18:00:00Z"),
									durationSeconds: 3600,
								},
							],
							cursor: null,
							isDone: false,
						}
					: { items: [], cursor: null, isDone: true },
			"workoutSessions:getById": () => ({
				_id: "session_1",
				name: "Legs",
				status: "completed",
				startTime: Date.parse("2026-11-09T18:00:00Z"),
				exercises: [{ exerciseId: SQUAT, plannedSets: [] }],
			}),
			"sets:listForSession": () => [
				{ exerciseId: SQUAT },
				{ exerciseId: SQUAT },
				{ exerciseId: "missing:exercise" },
			],
			"exercises:listPersonal": () => ({
				page: [],
				isDone: true,
				continueCursor: "",
			}),
			"nutritionDiary:day": () => ({
				date: "2026-11-10",
				entries: [{ _id: "entry_0" }, { _id: "entry_1" }],
				totals: macroTotals(1800, 120),
				revision: 1,
			}),
			"nutritionGoals:forDate": () => GOALS,
			"nutritionReview:week": () => ({
				startDate: "2026-11-09",
				endDate: "2026-11-15",
				days: [],
				averages: {
					energy: 1900,
					protein: null,
					energyDays: 1,
					proteinDays: 0,
					energyQualified: false,
					proteinQualified: false,
				},
			}),
		});
		const call = await callTool(backend, "open_foundry", {});
		expect(call.isError).toBeUndefined();
		expect(call.structuredContent).toMatchObject({
			view: "home",
			timeZone: "UTC",
			today: {
				date: "2026-11-10",
				nutrition: { entryCount: 2, energyKcal: 1800, proteinG: 120 },
				goals: [
					{ macro: "energyKcal", direction: "max", target: 2200 },
					{ macro: "proteinG", direction: "min", target: 150 },
				],
			},
			session: {
				id: "session_1",
				name: "Legs",
				status: "completed",
				startedAt: "2026-11-09T18:00:00.000Z",
				setCount: 3,
				exercises: [{ id: SQUAT, name: expect.any(String) }],
			},
			week: { weekStart: "2026-11-09", loggedDays: 0, energyAverageKcal: 1900 },
		});
		expect(call.content[0].text).toContain(
			"Showing Foundry home for 2026-11-10",
		);
		expect(backend.calls.some((c) => c.kind === "mutation")).toBe(false);
	});

	it("opens Foundry home without a session", async () => {
		const backend = fakeBackend({
			"workoutSessions:getActive": () => null,
			"activities:list": () => ({ items: [], cursor: null, isDone: true }),
			"nutritionDiary:day": () => ({
				date: "2026-11-10",
				entries: [],
				totals: macroTotals(0, 0),
				revision: 0,
			}),
			"nutritionGoals:forDate": () => ({ ...GOALS, basis: "none", goals: [] }),
			"nutritionReview:week": () => ({
				startDate: "2026-11-09",
				endDate: "2026-11-15",
				days: [],
				averages: {
					energy: null,
					protein: null,
					energyDays: 0,
					proteinDays: 0,
					energyQualified: false,
					proteinQualified: false,
				},
			}),
		});
		const call = await callTool(backend, "open_foundry", {});
		expect(call.structuredContent).toMatchObject({
			session: null,
			today: { nutrition: { entryCount: 0, energyKcal: null }, goals: [] },
		});
	});

	it("gates views and logging by scope", async () => {
		const readOnly = (await listTools(["foundry:read"])).map(
			(tool) => tool.name,
		);
		expect(readOnly).toEqual(expect.arrayContaining(Object.keys(VIEW_TOOLS)));
		expect(readOnly).not.toContain("log_food");
		expect(readOnly).not.toContain("save_food_review");

		const writeOnly = (await listTools(["foundry:write"])).map(
			(tool) => tool.name,
		);
		expect(writeOnly.some((name) => name in VIEW_TOOLS)).toBe(false);
		const resources = await result<{ resources: { uri: string }[] }>(
			await handleFoundryMcpRequest(
				rpc("resources/list"),
				options(fakeBackend(), ["foundry:write"]),
			),
		);
		expect(
			resources.resources.some((resource) => resource.uri.startsWith("ui://")),
		).toBe(false);
	});

	it("shows a week of training and nutrition", async () => {
		const backend = fakeBackend({
			"activities:list": () => ({
				items: [
					{
						id: "run_1",
						sport: "running",
						occurredAt: Date.parse("2026-11-11T07:00:00Z"),
						durationSeconds: 1800,
						distanceMeters: 5000,
					},
					{
						id: "session_1",
						sport: "strength",
						occurredAt: Date.parse("2026-11-09T18:00:00Z"),
						durationSeconds: 3600,
						title: "Push",
					},
				],
				cursor: null,
				isDone: true,
			}),
			"nutritionReview:week": (args: { startDate: string }) => ({
				startDate: args.startDate,
				endDate: "2026-11-15",
				days: Array.from({ length: 7 }, (_, index) => ({
					date: `2026-11-${String(9 + index).padStart(2, "0")}`,
					entryCount: index < 2 ? 3 : 0,
					totals: macroTotals(index < 2 ? 2000 : 0, index < 2 ? 140 : 0),
					goals: GOALS.goals,
					goalBasis: "effective",
					effectiveFrom: "2026-01-01",
				})),
				averages: {
					energy: 2000,
					protein: 140,
					energyDays: 2,
					proteinDays: 2,
					energyQualified: false,
					proteinQualified: false,
				},
			}),
		});
		const call = await callTool(backend, "show_week_overview", {
			weekStart: "2026-11-12",
		});
		expect(call.isError).toBeUndefined();
		const week = call.structuredContent as Record<string, never>;
		expect(week).toMatchObject({
			view: "week-overview",
			weekStart: "2026-11-09",
			weekEnd: "2026-11-15",
			previousWeekStart: "2026-11-02",
			nextWeekStart: "2026-11-16",
			isCurrentWeek: true,
			training: {
				strengthSessions: 1,
				runs: 1,
				rides: 0,
				distanceMeters: 5000,
				durationSeconds: 5400,
			},
			nutrition: {
				loggedDays: 2,
				energyAverageKcal: 2000,
				proteinAverageG: 140,
				goals: [
					{ macro: "energyKcal", direction: "max", target: 2200 },
					{ macro: "proteinG", direction: "min", target: 150 },
				],
			},
		});
		const days = week.days as {
			date: string;
			activities: { id: string }[];
			nutrition: { energyKcal: number | null };
		}[];
		expect(days[0].activities.map((a) => a.id)).toEqual(["session_1"]);
		expect(days[2].activities.map((a) => a.id)).toEqual(["run_1"]);
		expect(days[0].nutrition.energyKcal).toBe(2000);
		expect(days[3].nutrition.energyKcal).toBeNull();
		expect(backend.calls[0].args).toMatchObject({
			from: Date.parse("2026-11-09T00:00:00Z"),
			to: Date.parse("2026-11-16T00:00:00Z"),
		});
	});

	it("counts a week's days in the caller's time zone", async () => {
		const backend = fakeBackend({
			"activities:list": () => ({
				items: [
					// Monday 23:30 UTC is already Tuesday in Amsterdam.
					{
						id: "late",
						sport: "running",
						occurredAt: Date.parse("2026-11-09T23:30:00Z"),
						durationSeconds: 600,
					},
					// Sunday 23:30 UTC is Monday of the next week in Amsterdam.
					{
						id: "next_week",
						sport: "running",
						occurredAt: Date.parse("2026-11-15T23:30:00Z"),
						durationSeconds: 600,
					},
				],
				cursor: null,
				isDone: true,
			}),
			"nutritionReview:week": () => ({
				startDate: "2026-11-09",
				endDate: "2026-11-15",
				days: [],
				averages: {
					energy: null,
					protein: null,
					energyDays: 0,
					proteinDays: 0,
					energyQualified: false,
					proteinQualified: false,
				},
			}),
		});
		const call = await callTool(backend, "show_week_overview", {
			weekStart: "2026-11-09",
			timeZone: "Europe/Amsterdam",
		});
		expect(call.isError).toBeUndefined();
		const week = call.structuredContent as {
			timeZone: string;
			training: { runs: number };
			days: { date: string; activities: { id: string }[] }[];
		};
		expect(week.timeZone).toBe("Europe/Amsterdam");
		expect(week.days[0].activities).toEqual([]);
		expect(week.days[1].activities.map((a) => a.id)).toEqual(["late"]);
		expect(week.training.runs).toBe(1);
		expect(backend.calls[0].args).toMatchObject({
			from: Date.parse("2026-11-08T23:00:00Z"),
			to: Date.parse("2026-11-15T23:00:00Z"),
		});
		const utc = await callTool(backend, "show_week_overview", {
			weekStart: "2026-11-09",
		});
		expect(utc.structuredContent?.timeZone).toBe("UTC");
		expect(
			(await callTool(backend, "show_week_overview", { timeZone: "Mars/Base" }))
				.isError,
		).toBe(true);
	});

	it("reviews the nutrition week that holds any given day", async () => {
		const review = (args: { startDate: string }) => ({
			startDate: args.startDate,
		});
		for (const [day, monday] of [
			["2026-12-23", "2026-12-21"],
			["2026-12-21", "2026-12-21"],
			["2026-12-27", "2026-12-21"],
		]) {
			const backend = fakeBackend({ "nutritionReview:week": review });
			const call = await callTool(backend, "get_nutrition_week", {
				startDate: day,
			});
			expect(call.isError).toBeUndefined();
			expect(backend.calls[0]?.args).toMatchObject({ startDate: monday });
		}
	});

	it("refuses a nutrition week start that is no real date", async () => {
		for (const startDate of ["2026-02-30", "abc"]) {
			const backend = fakeBackend();
			const call = await callTool(backend, "get_nutrition_week", {
				startDate,
			});
			expect(call.isError).toBe(true);
			expect(backend.calls).toHaveLength(0);
		}
	});

	it("rejects an impossible week start", async () => {
		const call = await callTool(fakeBackend(), "show_week_overview", {
			weekStart: "2026-02-31",
		});
		expect(call.isError).toBe(true);
	});

	it("reviews proposed food without logging it", async () => {
		const backend = fakeBackend({
			"nutritionDiary:day": () => ({
				date: "2026-11-10",
				entries: [{ _id: "entry_0" }],
				totals: macroTotals(500, 30),
				revision: 1,
			}),
			"nutritionGoals:forDate": () => GOALS,
		});
		const review = async (scopes: string[]) =>
			(
				await callTool(
					backend,
					"review_food_log",
					{
						date: "2026-11-10",
						meal: "breakfast",
						items: [{ foodId: "shipped:banana", servingIndex: 0, quantity: 2 }],
					},
					scopes,
				)
			).structuredContent as {
				canLog: boolean;
				items: {
					name: { en: string; nl: string };
					quantity: number;
					servings: { perQuantity: { energyKcal: number | null } }[];
				}[];
				logged: { entryCount: number; energyKcal: number };
				goals: unknown[];
			};
		const full = await review(READ_WRITE);
		expect(full).toMatchObject({
			view: "food-log",
			date: "2026-11-10",
			meal: "breakfast",
			canLog: true,
			logged: { entryCount: 1, energyKcal: 500, proteinG: 30 },
		});
		expect(full.goals).toHaveLength(2);
		expect(full.items[0].name.en.toLowerCase()).toContain("banana");
		expect(full.items[0].name.nl).toBeTruthy();
		expect(full.items[0].servings[0].perQuantity.energyKcal).toBeGreaterThan(0);
		expect((await review(["foundry:read"])).canLog).toBe(false);
		expect(backend.calls.some((c) => c.kind === "mutation")).toBe(false);
	});

	it("keeps the review's text short and gives each review its own ID", async () => {
		const backend = fakeBackend({
			"nutritionDiary:day": () => ({
				date: "2026-11-10",
				entries: [{ _id: "entry_0" }],
				totals: macroTotals(500, 30),
				revision: 1,
			}),
			"nutritionGoals:forDate": () => GOALS,
		});
		const review = () =>
			callTool(backend, "review_food_log", {
				date: "2026-11-10",
				meal: "breakfast",
				items: [{ foodId: "shipped:banana", servingIndex: 0, quantity: 2 }],
			});
		const [first, second] = [await review(), await review()];
		const text = first.content[0]?.text ?? "";
		expect(text).toMatch(
			/^Showing 1 proposed item\(s\) for breakfast on 2026-11-10: 2 × /,
		);
		expect(text).toContain("Nothing is logged yet");
		expect(text).toContain("already logged that day 500 kcal");
		expect(text).not.toContain("perQuantity");
		expect(text.length).toBeLessThan(400);
		expect(first.structuredContent?.items).toBeDefined();
		expect(first.structuredContent?.reviewId).toEqual(expect.any(String));
		expect(first.structuredContent?.reviewId).not.toBe(
			second.structuredContent?.reviewId,
		);
	});

	it("tells a view an idempotency conflict by code", async () => {
		const backend = fakeBackend({
			"nutritionDiary:applyOperation": () => {
				throw new ConvexError({ code: "operationConflict" });
			},
		});
		const call = await callTool(backend, "log_food", {
			idempotencyKey: "view-key-0001",
			date: "2026-11-10",
			meal: "breakfast",
			foodId: "shipped:banana",
			servingIndex: 0,
			quantity: 3,
		});
		expect(call.isError).toBe(true);
		expect(call.structuredContent).toEqual({
			error: { code: "operationConflict" },
		});
	});

	it("refuses a review with an unknown serving", async () => {
		const backend = fakeBackend({
			"nutritionDiary:day": () => ({
				date: "2026-11-10",
				entries: [],
				totals: macroTotals(0, 0),
			}),
			"nutritionGoals:forDate": () => GOALS,
		});
		const call = await callTool(backend, "review_food_log", {
			date: "2026-11-10",
			meal: "lunch",
			items: [{ foodId: "shipped:banana", servingIndex: 99, quantity: 1 }],
		});
		expect(call.isError).toBe(true);
		expect(call.content[0]?.text).toContain("servingIndex");
	});

	it("does not log a food twice when the view retries with the same key", async () => {
		const receipts = new Map<string, { entryIds: string[] }>();
		const entries: string[] = [];
		const backend = fakeBackend({
			"nutritionDiary:applyOperation": (args: { operationId: string }) => {
				const seen = receipts.get(args.operationId);
				if (seen) return seen;
				entries.push(args.operationId);
				const receipt = { entryIds: [`entry_${entries.length}`] };
				receipts.set(args.operationId, receipt);
				return receipt;
			},
			"nutritionDiary:day": () => ({
				date: "2026-11-10",
				entries: [],
				totals: macroTotals(0, 0),
				revision: 1,
			}),
		});
		const log = () =>
			callTool(backend, "log_food", {
				idempotencyKey: "view-key-0001",
				date: "2026-11-10",
				meal: "breakfast",
				foodId: "shipped:banana",
				servingIndex: 0,
				quantity: 1,
			});
		const first = await log();
		const retry = await log();
		expect(retry.structuredContent?.entryId).toBe(
			first.structuredContent?.entryId,
		);
		expect(entries).toEqual(["mcp:view-key-0001"]);
	});

	it("shows exercise progress for a range and metric", async () => {
		const day = (date: string) => Date.parse(`${date}T18:00:00Z`);
		const set = (
			sessionId: string,
			date: string,
			weight: number,
			reps: number,
			setType = "working",
		) => ({
			_id: `${sessionId}-${weight}-${reps}`,
			sessionId,
			exerciseId: SQUAT,
			reps,
			weight,
			unit: "kg",
			setType,
			loggedAt: day(date),
			sessionDate: day(date),
		});
		const backend = fakeBackend({
			"exercises:listPersonal": () => ({
				page: [],
				isDone: true,
				continueCursor: "",
			}),
			"exercises:getHistory": () => [
				set("old", "2026-01-05", 200, 1),
				set("s1", "2026-10-20", 60, 10, "warmup"),
				set("s1", "2026-10-20", 100, 5),
				set("s1", "2026-10-20", 110, 1),
				set("s2", "2026-11-03", 105, 5),
			],
			"progress:weeklyVolume": () => [
				{ week: "2026-W02", volume: 200 },
				{ week: "2026-W43", volume: 610 },
				{ week: "2026-W45", volume: 525 },
			],
			"oneRepMaxes:listForExercise": () => [
				{
					_id: "orm_1",
					date: day("2026-11-01"),
					value: 120,
					unit: "kg",
					source: "manual",
				},
			],
		});
		const call = await callTool(backend, "show_exercise_progress", {
			exerciseId: SQUAT,
			range: "4w",
		});
		expect(call.isError).toBeUndefined();
		expect(call.structuredContent).toMatchObject({
			view: "exercise-progress",
			exercise: { id: SQUAT },
			range: "4w",
			metric: "e1rm",
			unit: "kg",
			points: [
				{ date: "2026-10-20", value: 116.7, weight: 100, reps: 5 },
				{ date: "2026-11-03", value: 122.5, weight: 105, reps: 5 },
			],
			weeklyVolume: [
				{ week: "2026-W43", volume: 610 },
				{ week: "2026-W45", volume: 525 },
			],
			oneRepMaxes: [{ date: "2026-11-01", value: 120, source: "manual" }],
			summary: { sessions: 2, latest: 122.5, best: 122.5, change: 5.8 },
		});

		const topSet = await callTool(backend, "show_exercise_progress", {
			exerciseId: SQUAT,
			range: "1y",
			metric: "topSet",
		});
		expect(
			((topSet.structuredContent?.points ?? []) as { value: number }[]).map(
				(p) => p.value,
			),
		).toEqual([200, 110, 105]);
	});

	it("dates exercise progress in the caller's time zone", async () => {
		const late = Date.parse("2026-11-03T23:30:00Z");
		const backend = fakeBackend({
			"exercises:listPersonal": () => ({
				page: [],
				isDone: true,
				continueCursor: "",
			}),
			"exercises:getHistory": () => [
				{
					_id: "set_1",
					sessionId: "s1",
					exerciseId: SQUAT,
					reps: 5,
					weight: 100,
					unit: "kg",
					setType: "working",
					loggedAt: late,
					sessionDate: late,
				},
			],
			"progress:weeklyVolume": () => [],
			"oneRepMaxes:listForExercise": () => [],
		});
		const call = await callTool(backend, "show_exercise_progress", {
			exerciseId: SQUAT,
			range: "4w",
			timeZone: "Europe/Amsterdam",
		});
		expect(call.structuredContent).toMatchObject({
			timeZone: "Europe/Amsterdam",
			from: "2026-10-13",
			points: [{ date: "2026-11-04" }],
		});
		expect(
			backend.calls.find((c) => c.name === "progress:weeklyVolume")?.args,
		).toMatchObject({ utcOffsetMinutes: 60, timeZone: "Europe/Amsterdam" });
		const utc = await callTool(backend, "show_exercise_progress", {
			exerciseId: SQUAT,
			range: "4w",
		});
		expect(utc.structuredContent).toMatchObject({
			timeZone: "UTC",
			points: [{ date: "2026-11-03" }],
		});
	});

	it("plots no load progress for a timed hold", async () => {
		const day = Date.parse("2026-11-03T18:00:00Z");
		const backend = fakeBackend({
			"exercises:listPersonal": () => ({
				page: [],
				isDone: true,
				continueCursor: "",
			}),
			"exercises:getHistory": () => [
				{
					_id: "plank-1",
					sessionId: "s1",
					exerciseId: "shipped:exercise:plank",
					reps: 60,
					weight: 10,
					unit: "kg",
					setType: "working",
					loggedAt: day,
					sessionDate: day,
				},
			],
			"progress:weeklyVolume": () => [],
			"oneRepMaxes:listForExercise": () => [],
		});
		const call = await callTool(backend, "show_exercise_progress", {
			exerciseId: "shipped:exercise:plank",
			range: "4w",
		});
		expect(call.isError).toBeUndefined();
		expect(call.structuredContent).toMatchObject({ points: [] });
	});

	it("refuses progress for an unknown exercise", async () => {
		const backend = fakeBackend({
			"exercises:listPersonal": () => ({
				page: [],
				isDone: true,
				continueCursor: "",
			}),
			"exercises:getHistory": () => [],
			"progress:weeklyVolume": () => [],
			"oneRepMaxes:listForExercise": () => [],
		});
		const call = await callTool(backend, "show_exercise_progress", {
			exerciseId: "nope",
		});
		expect(call.isError).toBe(true);
	});
});

const modules = import.meta.glob("../../../convex/**/*.*s");
describe("saved meal combos", () => {
	const pasta = {
		foodId: "shipped:pasta-white-av-boiled",
		servingIndex: 0,
		quantity: 1,
	};
	const create = {
		idempotencyKey: "macaroni-1",
		name: "Macaroni",
		items: [pasta, { ...pasta, quantity: 0.5 }],
	};
	const log = {
		idempotencyKey: "dinner-1",
		date: "2026-11-09",
		meal: "dinner",
		multiplier: 0.5,
	};
	it("saves, finds and logs half a macaroni combo once, then edits only future meals", async () => {
		const t = convexTest(schema, modules);
		const backend = t.withIdentity({
			subject: "user_1",
		}) as unknown as FoundryBackend;
		const saved = await callTool(backend, "create_combo", create);
		expect(saved.isError, saved.content[0].text).toBeUndefined();
		expect(
			(await callTool(backend, "create_combo", create)).structuredContent,
		).toEqual(saved.structuredContent);
		expect(
			(await callTool(backend, "create_combo", { ...create, name: "Other" }))
				.isError,
		).toBe(true);
		const comboId = saved.structuredContent?.comboId;
		const listed = await callTool(backend, "list_combos", {
			query: "macaroni",
		});
		expect(listed.structuredContent).toMatchObject({
			combos: [
				{
					comboId,
					name: "Macaroni",
					revision: 1,
					items: [{ amount: 200 }, { amount: 100 }],
					totals: { energy_kcal: 426 },
				},
			],
		});
		const request = { ...log, comboId, revision: 1 };
		const dinner = await callTool(backend, "log_combo", request);
		expect(
			dinner.structuredContent?.entryIds,
			dinner.content[0].text,
		).toHaveLength(2);
		const day = (
			await callTool(backend, "get_nutrition_day", { date: log.date })
		).structuredContent;
		expect({ day }).toMatchObject({
			day: {
				entries: [
					{ meal: "dinner", combo: "Macaroni", amount: 100 },
					{ combo: "Macaroni", amount: 50 },
				],
				totals: { energy_kcal: 213 },
			},
		});
		expect(
			(await callTool(backend, "log_combo", request)).structuredContent,
		).toEqual(dinner.structuredContent);
		const edit = {
			comboId,
			revision: 1,
			idempotencyKey: "edit-key-1",
			name: "Pasta",
			items: [{ ...pasta, quantity: 2 }],
		};
		const updated = await callTool(backend, "update_combo", edit);
		expect(
			(await callTool(backend, "log_combo", request)).structuredContent,
		).toEqual(dinner.structuredContent);
		expect(
			(await callTool(backend, "create_combo", create)).structuredContent,
		).toEqual(saved.structuredContent);
		expect(updated.structuredContent).toMatchObject({
			comboId,
			revision: 2,
			name: "Pasta",
			items: [{ amount: 400 }],
		});
		expect(
			(
				await callTool(backend, "update_combo", {
					...edit,
					idempotencyKey: "stale-key",
				})
			).isError,
		).toBe(true);
		expect(
			(
				await callTool(backend, "log_combo", {
					...request,
					revision: 2,
					date: "2026-11-10",
					idempotencyKey: "dinner-2",
				})
			).structuredContent,
		).toMatchObject({ entryIds: [expect.any(String)] });
		expect({
			day: (
				await callTool(backend, "get_nutrition_day", { date: "2026-11-10" })
			).structuredContent,
		}).toMatchObject({
			day: {
				entries: [{ combo: "Pasta", amount: 200 }],
				totals: { energy_kcal: 284 },
			},
		});
		expect(
			(await callTool(backend, "get_nutrition_day", { date: log.date }))
				.structuredContent,
		).toEqual(day);
		const other = t.withIdentity({
			subject: "other",
		}) as unknown as FoundryBackend;
		expect(
			(await callTool(other, "list_combos", {})).structuredContent,
		).toMatchObject({ combos: [] });
		expect(
			(await callTool(other, "log_combo", { ...request, revision: 2 })).isError,
		).toBe(true);
		expect(
			(await callTool(other, "update_combo", { ...edit, revision: 2 })).isError,
		).toBe(true);
		expect((await callTool(other, "create_combo", create)).isError).toBe(true);
	});
	it("rejects a combo changed between resolving portions and committing the batch", async () => {
		const backend = convexTest(schema, modules).withIdentity({
			subject: "user_1",
		}) as unknown as FoundryBackend;
		const comboId = (await callTool(backend, "create_combo", create))
			.structuredContent?.comboId;
		let edited = false;
		const racing: FoundryBackend = {
			query: backend.query,
			async mutation(ref, args) {
				const result = await callTool(backend, "update_combo", {
					comboId,
					revision: 1,
					idempotencyKey: "rename-key",
					name: "New meal",
				});
				edited = result.structuredContent?.revision === 2;
				return backend.mutation(ref, args);
			},
		};
		expect(
			(await callTool(racing, "log_combo", { ...log, comboId, revision: 1 }))
				.isError,
		).toBe(true);
		expect(edited).toBe(true);
		expect(
			(await callTool(backend, "get_nutrition_day", { date: log.date }))
				.structuredContent,
		).toMatchObject({ entries: [] });
	});
	it("replays creation after a personal source disappears and blocks new logs", async () => {
		const t = convexTest(schema, modules);
		const backend = t.withIdentity({
			subject: "user_1",
		}) as unknown as FoundryBackend;
		const id = "sauce";
		const payload = JSON.stringify({
			id,
			name: { en: "Sauce", nl: "Saus" },
			baseUnit: "g",
			nutrients: {
				...Object.fromEntries(
					NUTRIENT_KEYS.map((key) => [key, { kind: "absent" }]),
				),
				energy: { kind: "value", amount: 50 },
			},
			servings: [{ label: { en: "Bowl", nl: "Kom" }, amount: 50 }],
			provenance: {
				recordOrigin: "personal",
				nutritionSource: "manual",
				locallyEdited: false,
			},
			createdAt: 1,
			updatedAt: 1,
		});
		await backend.mutation(api.nutritionLibrary.save, {
			expectedSubject: "user_1",
			operationId: "add-sauce",
			operation: {
				kind: "upsert",
				expectedRevision: 0,
				record: { id, kind: "food", payload },
			},
		});
		const request = {
			...create,
			items: [
				pasta,
				{ foodId: "personal:sauce", servingIndex: 0, quantity: 1 },
			],
		};
		const saved = await callTool(backend, "create_combo", request);
		expect(saved.structuredContent).toMatchObject({
			totals: { energy_kcal: 309 },
		});
		await backend.mutation(api.nutritionLibrary.save, {
			expectedSubject: "user_1",
			operationId: "change-sauce-unit",
			operation: {
				kind: "upsert",
				expectedRevision: 1,
				record: {
					id,
					kind: "food",
					payload: JSON.stringify({ ...JSON.parse(payload), baseUnit: "ml" }),
				},
			},
		});
		const other = await callTool(backend, "create_combo", {
			...create,
			name: "Pasta",
			idempotencyKey: "plain-pasta",
		});
		expect(
			(await callTool(backend, "list_combos", {})).structuredContent,
		).toMatchObject({
			combos: [
				{
					comboId: saved.structuredContent?.comboId,
					revision: 1,
					totals: { energy_kcal: 309 },
					items: [
						{ available: true },
						{ available: false, baseUnit: "g", amount: 50 },
					],
				},
				{ comboId: other.structuredContent?.comboId, name: "Pasta" },
			],
		});
		expect(
			(
				await callTool(backend, "log_combo", {
					...log,
					comboId: saved.structuredContent?.comboId,
					revision: 1,
				})
			).isError,
		).toBe(true);
		await backend.mutation(api.nutritionLibrary.save, {
			expectedSubject: "user_1",
			operationId: "drop-sauce",
			operation: {
				kind: "remove",
				expectedRevision: 2,
				recordId: id,
				recordKind: "food",
			},
		});
		expect(
			(await callTool(backend, "create_combo", request)).structuredContent,
		).toEqual(saved.structuredContent);
		expect(
			(await callTool(backend, "list_combos", {})).structuredContent,
		).toMatchObject({
			combos: [
				{ items: [{ available: true }, { available: false }] },
				{ name: "Pasta" },
			],
		});
		expect(
			(
				await callTool(backend, "log_combo", {
					...log,
					comboId: saved.structuredContent?.comboId,
					revision: 1,
				})
			).isError,
		).toBe(true);
		await expect(
			t.query(api.nutritionLibrary.comboReceipt, {
				operationId: "mcp:macaroni-1",
				comboRequest: "",
				diary: false,
			}),
		).rejects.toThrow("unauthenticated");
	});
	it("rejects incomplete or invalid meals without a partial save", async () => {
		const backend = convexTest(schema, modules).withIdentity({
			subject: "user_1",
		}) as unknown as FoundryBackend;
		for (const invalid of [
			{ name: " " },
			{ items: [] },
			{ items: [pasta, { ...pasta, quantity: 0 }] },
			{ items: [pasta, { ...pasta, servingIndex: 45 }] },
			{ items: [pasta, { ...pasta, foodId: "personal:unknown" }] },
		]) {
			expect(
				(await callTool(backend, "create_combo", { ...create, ...invalid }))
					.isError,
			).toBe(true);
		}
		expect(
			(await callTool(backend, "list_combos", {})).structuredContent,
		).toMatchObject({ combos: [] });
	});
});

it.each(["fresh", "partial"])(
	"persists all five reviewed lunch foods exactly once (%s save and replay)",
	async (scenario) => {
		const backend = convexTest(schema, modules).withIdentity({
			subject: "user_1",
		}) as unknown as FoundryBackend;
		for (const [id, name] of [
			["salad", "Basic Eisalade"],
			["skyr", "Skyr Ijslandse Stijl"],
		]) {
			const payload = JSON.stringify({
				id,
				name: { en: name, nl: name },
				baseUnit: "g",
				nutrients: {
					...Object.fromEntries(
						NUTRIENT_KEYS.map((key) => [key, { kind: "absent" }]),
					),
					energy: { kind: "value", amount: 50 },
				},
				servings: [{ label: { en: "Bowl", nl: "Kom" }, amount: 50 }],
				provenance: {
					recordOrigin: "personal",
					nutritionSource: "manual",
					locallyEdited: false,
				},
				createdAt: 1,
				updatedAt: 1,
			});
			await backend.mutation(api.nutritionLibrary.save, {
				expectedSubject: "user_1",
				operationId: `add-${id}`,
				operation: {
					kind: "upsert",
					expectedRevision: 0,
					record: { id, kind: "food", payload },
				},
			});
		}
		const meal = { date: "2026-12-23", meal: "lunch" };
		const items = [
			"shipped:lidl-tiger-roll",
			"shipped:beef-steak-tartare-spiced-filet-americain",
			"personal:salad",
			"personal:skyr",
			"shipped:banana",
		].map((foodId) => ({ foodId, servingIndex: 0, quantity: 1 }));
		const review = await callTool(backend, "review_food_log", {
			...meal,
			items,
		});
		const card = review.structuredContent as {
			reviewId: string;
			items: { name: { nl: string } }[];
		};
		expect(card.items.map((item) => item.name.nl)).toEqual([
			"Tijgerbol",
			"Filet americain",
			"Basic Eisalade",
			"Skyr Ijslandse Stijl",
			"Banaan",
		]);
		const rows = items.map((item, index) => ({
			...item,
			idempotencyKey: `${card.reviewId}:${index}`,
		}));
		const day = () =>
			backend.query(api.nutritionDiary.day, { date: meal.date });
		const save = (items: typeof rows) =>
			callTool(backend, "save_food_review", {
				...meal,
				items,
				confirmed: true,
			});
		if (scenario === "partial") {
			for (const row of rows.slice(0, 2))
				await callTool(backend, "log_food", { ...meal, ...row });
			expect((await day()).entries).toHaveLength(2);
			const partial = await save(
				rows.map((item, i) =>
					i === 2 ? { ...item, foodId: "personal:missing" } : item,
				),
			);
			expect(partial.structuredContent?.results).toMatchObject([
				{ entryId: expect.any(String) },
				{ entryId: expect.any(String) },
				{ error: "unavailable" },
				{ entryId: expect.any(String) },
				{ entryId: expect.any(String) },
			]);
			expect((await day()).entries).toHaveLength(4);
		}
		const complete = await save(rows);
		expect((await save(rows)).structuredContent).toEqual(
			complete.structuredContent,
		);
		expect((await day()).entries.map((entry) => entry.name.nl).sort()).toEqual(
			card.items.map((item) => item.name.nl).sort(),
		);
	},
);
