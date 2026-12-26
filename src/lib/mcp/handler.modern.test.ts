import { getShippedExercise } from "@foundry/core/exercises";
import { getFunctionName } from "convex/server";
import { describe, expect, it } from "vitest";
import type { McpAccess } from "./auth";
import { type FoundryMcpOptions, handleFoundryMcpRequest } from "./handler";
import { INSTRUCTIONS } from "./server";
import { SKILL_SCOPES, skillFiles } from "./skills";
import type { FoundryBackend } from "./tools/define";

/** Protocol revision 2026-07-28: no initialize; every request carries its envelope. */
const REVISION = "2026-07-28";
const ORIGIN = "https://foundry.example";
const READ = ["foundry:read"];
const WRITE = ["foundry:write"];
const READ_WRITE = [...READ, ...WRITE];
const WRITE_SKILLS = Object.entries(SKILL_SCOPES)
	.filter(([, scope]) => scope === "write")
	.map(([name]) => name);
const READ_SKILLS = Object.entries(SKILL_SCOPES)
	.filter(([, scope]) => scope === "read")
	.map(([name]) => name);
const SQUAT = "shipped:exercise:barbell-back-squat";

type Call = { name: string; args: unknown };

function fakeBackend(responses: Record<string, (args: never) => unknown> = {}) {
	const calls: Call[] = [];
	const run = async (reference: never, args: never) => {
		const name = getFunctionName(reference);
		calls.push({ name, args });
		const respond = responses[name];
		if (!respond) throw new Error(`unexpected call ${name}`);
		return respond(args);
	};
	const backend = { query: run, mutation: run } as unknown as FoundryBackend;
	return { backend, calls };
}

function options(
	backend: FoundryBackend,
	scopes: string[] = READ_WRITE,
): FoundryMcpOptions {
	return {
		issuer: "https://clerk.example",
		verifyToken: async (token): Promise<McpAccess | undefined> =>
			token === "good"
				? {
						userId: "user_1",
						clientId: "client_1",
						scopes: new Set(scopes),
						token,
					}
				: undefined,
		createBackend: () => backend,
		fetchUserInfo: async () => ({}),
		now: () => new Date("2026-11-10T12:00:00Z"),
	};
}

type Capabilities = Record<string, unknown>;

function modern(
	method: string,
	params: Record<string, unknown> = {},
	capabilities: Capabilities = {},
) {
	const headers = new Headers({
		accept: "application/json, text/event-stream",
		"content-type": "application/json",
		authorization: "Bearer good",
		"mcp-protocol-version": REVISION,
		"mcp-method": method,
	});
	const name = params.name ?? params.uri;
	if (typeof name === "string") headers.set("mcp-name", name);
	return new Request(`${ORIGIN}/mcp`, {
		method: "POST",
		headers,
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method,
			params: {
				...params,
				_meta: {
					"io.modelcontextprotocol/protocolVersion": REVISION,
					"io.modelcontextprotocol/clientInfo": { name: "test", version: "1" },
					"io.modelcontextprotocol/clientCapabilities": capabilities,
				},
			},
		}),
	});
}

type Rpc<T> = { result?: T; error?: { code: number; message: string } };

async function send<T>(
	request: Request,
	backend: FoundryBackend = fakeBackend().backend,
	scopes: string[] = READ_WRITE,
): Promise<Rpc<T>> {
	const response = await handleFoundryMcpRequest(
		request,
		options(backend, scopes),
	);
	expect(response.status).toBe(200);
	return (await response.json()) as Rpc<T>;
}

type SkillEntry = {
	uri: string;
	frontmatter: { name: string };
	resources: { uri: string; digest: string; size: number }[];
};

async function listSkills(scopes: string[]) {
	const reply = await send<{ skills: SkillEntry[] }>(
		modern("skills/list"),
		undefined,
		scopes,
	);
	return reply.result?.skills ?? [];
}

async function sha256(text: string) {
	const digest = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(text),
	);
	return `sha256:${Array.from(new Uint8Array(digest), (byte) =>
		byte.toString(16).padStart(2, "0"),
	).join("")}`;
}

describe("Foundry MCP skills", () => {
	it("lists every skill for a read and write grant", async () => {
		const names = (await listSkills(READ_WRITE)).map(
			(skill) => skill.frontmatter.name,
		);
		expect(names.sort()).toEqual(Object.keys(SKILL_SCOPES).sort());
	});

	it("lists no write skill for a read-only grant", async () => {
		const names = (await listSkills(READ)).map(
			(skill) => skill.frontmatter.name,
		);
		expect(names).toEqual(READ_SKILLS);
	});

	it("lists only write skills for a write-only grant", async () => {
		const names = (await listSkills(WRITE)).map(
			(skill) => skill.frontmatter.name,
		);
		expect(names.sort()).toEqual([...WRITE_SKILLS].sort());
	});

	it.each(WRITE_SKILLS)(
		"refuses to get or read %s with a read-only grant",
		async (name) => {
			const uri = `skill://${name}/SKILL.md`;
			const get = await send(modern("skills/get", { uri }), undefined, READ);
			expect(get.error?.code).toBe(-32602);
			const read = await send(
				modern("resources/read", { uri }),
				undefined,
				READ,
			);
			expect(read.error?.code).toBe(-32602);
		},
	);

	it("serves each skill's bytes with the digest it lists", async () => {
		const files = skillFiles();
		for (const skill of await listSkills(READ_WRITE)) {
			for (const resource of skill.resources) {
				const read = await send<{ contents: { text: string }[] }>(
					modern("resources/read", { uri: resource.uri }),
				);
				const text = read.result?.contents[0]?.text ?? "";
				expect(text).toBe(files[resource.uri.replace("skill://", "")]);
				expect(await sha256(text)).toBe(resource.digest);
			}
		}
	});

	it("names every tool a skill mentions exactly", async () => {
		const tools = await send<{ tools: { name: string }[] }>(
			modern("tools/list"),
		);
		const names = new Set(tools.result?.tools.map((tool) => tool.name));
		for (const [path, text] of Object.entries(skillFiles())) {
			const mentioned = [...text.matchAll(/`([a-z]+(?:_[a-z0-9]+)+)`/g)].map(
				(match) => match[1],
			);
			const unknown = mentioned.filter(
				(name) =>
					!names.has(name) &&
					!["go_to_week", "set_range", "add_item"].includes(name),
			);
			expect(unknown, path).toEqual([]);
		}
	});

	it("keeps workflows out of the instructions", () => {
		for (const tool of [
			"start_strength_session",
			"add_exercise_to_session",
			"review_food_log",
			"log_food",
			"show_week_overview",
			"create_routine",
		])
			expect(INSTRUCTIONS).not.toContain(tool);
	});
});

const ELICIT = { elicitation: { form: {} } };

function oneRepMaxBackend() {
	return fakeBackend({
		"exercises:listPersonal": () => ({
			page: [],
			isDone: true,
			continueCursor: "",
		}),
		"oneRepMaxes:addManual": () => "orm_1",
	});
}

function recordOneRepMax(extra: Record<string, unknown> = {}) {
	return {
		name: "record_one_rep_max",
		arguments: {
			idempotencyKey: "orm-key-1",
			exerciseId: SQUAT,
			value: 140,
			unit: "kg",
			...extra,
		},
	};
}

type CallResult = {
	resultType?: string;
	inputRequests?: Record<
		string,
		{ method: string; params: { message: string; requestedSchema: unknown } }
	>;
	isError?: boolean;
	structuredContent?: Record<string, unknown>;
	content?: { text: string }[];
};

const writes = (calls: Call[]) =>
	calls.filter((call) => call.name === "oneRepMaxes:addManual");

describe("Foundry MCP elicitation", () => {
	it("replays a logged combo before eliciting against a changed revision", async () => {
		const { backend, calls } = fakeBackend({
			"nutritionLibrary:comboReceipt": () => ({
				entryIds: ["entry1"],
				clientEntryIds: ["client1"],
			}),
		});
		const reply = await send<CallResult>(
			modern(
				"tools/call",
				{
					name: "log_combo",
					arguments: {
						idempotencyKey: "dinner-1",
						comboId: "macaroni",
						revision: 1,
						date: "2026-11-09",
						meal: "dinner",
					},
				},
				ELICIT,
			),
			backend,
		);
		expect(reply.result).toMatchObject({
			structuredContent: { entryIds: ["entry1"] },
		});
		expect(calls.map((c) => c.name)).toEqual(["nutritionLibrary:comboReceipt"]);
	});
	it("asks for confirmation before creating a new combo", async () => {
		const { backend, calls } = fakeBackend({
			"nutritionLibrary:comboReceipt": () => null,
		});
		const reply = await send<CallResult>(
			modern(
				"tools/call",
				{
					name: "create_combo",
					arguments: {
						idempotencyKey: "macaroni-1",
						name: "Macaroni",
						items: [
							{
								foodId: "shipped:pasta-white-av-boiled",
								servingIndex: 0,
								quantity: 1,
							},
						],
					},
				},
				ELICIT,
			),
			backend,
		);
		expect(reply.result?.inputRequests?.confirm?.params.message).toContain(
			"Macaroni",
		);
		expect(calls.map((c) => c.name)).toEqual(["nutritionLibrary:comboReceipt"]);
	});
	it("asks a client with form elicitation to confirm before writing", async () => {
		const { backend, calls } = oneRepMaxBackend();
		const first = await send<CallResult>(
			modern("tools/call", recordOneRepMax(), ELICIT),
			backend,
		);
		expect(first.result?.resultType).toBe("input_required");
		const request = first.result?.inputRequests?.confirm;
		expect(request?.method).toBe("elicitation/create");
		expect(request?.params.message).toBe(
			`Record a one-rep max of 140 kg for ${getShippedExercise(SQUAT)?.name}?`,
		);
		expect(writes(calls)).toHaveLength(0);

		const retry = await send<CallResult>(
			modern(
				"tools/call",
				{
					...recordOneRepMax(),
					inputResponses: {
						confirm: { action: "accept", content: { save: true } },
					},
				},
				ELICIT,
			),
			backend,
		);
		expect(retry.result?.resultType).toBe("complete");
		expect(retry.result?.structuredContent).toEqual({ oneRepMaxId: "orm_1" });
		expect(writes(calls)).toHaveLength(1);
	});

	it.each([
		["declines", { action: "decline" }],
		["cancels", { action: "cancel" }],
		["unticks save", { action: "accept", content: { save: false } }],
	])("writes nothing when the user %s", async (_, answer) => {
		const { backend, calls } = oneRepMaxBackend();
		const reply = await send<CallResult>(
			modern(
				"tools/call",
				{ ...recordOneRepMax(), inputResponses: { confirm: answer } },
				ELICIT,
			),
			backend,
		);
		expect(reply.result?.isError).toBeUndefined();
		expect(reply.result?.structuredContent).toEqual({ saved: false });
		expect(reply.result?.content?.[0]?.text).toContain("Not saved");
		expect(writes(calls)).toHaveLength(0);
	});

	it("treats an empty elicitation capability as form mode", async () => {
		const { backend, calls } = oneRepMaxBackend();
		const reply = await send<CallResult>(
			modern("tools/call", recordOneRepMax(), { elicitation: {} }),
			backend,
		);
		expect(reply.result?.resultType).toBe("input_required");
		expect(writes(calls)).toHaveLength(0);
	});

	it.each([
		["without elicitation", {}],
		["with URL elicitation only", { elicitation: { url: {} } }],
	])("writes on the first call for a client %s", async (_, capabilities) => {
		const { backend, calls } = oneRepMaxBackend();
		const reply = await send<CallResult>(
			modern("tools/call", recordOneRepMax(), capabilities),
			backend,
		);
		expect(reply.result?.resultType).toBe("complete");
		expect(reply.result?.structuredContent).toEqual({ oneRepMaxId: "orm_1" });
		expect(writes(calls)).toHaveLength(1);
	});

	it("skips the question when the agent says the user gave every value", async () => {
		const { backend, calls } = oneRepMaxBackend();
		const reply = await send<CallResult>(
			modern("tools/call", recordOneRepMax({ confirmed: true }), ELICIT),
			backend,
		);
		expect(reply.result?.resultType).toBe("complete");
		expect(writes(calls)).toHaveLength(1);
	});

	it("writes on the first call over the 2025 fallback, which cannot elicit", async () => {
		const { backend, calls } = oneRepMaxBackend();
		const request = new Request(`${ORIGIN}/mcp`, {
			method: "POST",
			headers: {
				accept: "application/json, text/event-stream",
				"content-type": "application/json",
				authorization: "Bearer good",
			},
			body: JSON.stringify({
				jsonrpc: "2.0",
				id: 1,
				method: "tools/call",
				params: recordOneRepMax(),
			}),
		});
		const reply = await send<CallResult>(request, backend);
		expect(reply.result?.structuredContent).toEqual({ oneRepMaxId: "orm_1" });
		expect(writes(calls)).toHaveLength(1);
	});

	it("shows the food and serving in the log_food question", async () => {
		const { backend } = fakeBackend();
		const reply = await send<CallResult>(
			modern(
				"tools/call",
				{
					name: "log_food",
					arguments: {
						idempotencyKey: "food-key-1",
						date: "2026-11-10",
						meal: "breakfast",
						foodId: "shipped:banana",
						servingIndex: 0,
						quantity: 2,
					},
				},
				ELICIT,
			),
			backend,
		);
		expect(reply.result?.inputRequests?.confirm?.params.message).toMatch(
			/^Log Banana, 2 × .+, for breakfast on 2026-11-10\?$/,
		);
	});

	it("refuses an unknown servingIndex before asking", async () => {
		const { backend, calls } = fakeBackend();
		const reply = await send<CallResult>(
			modern(
				"tools/call",
				{
					name: "log_food",
					arguments: {
						idempotencyKey: "food-key-3",
						date: "2026-11-10",
						meal: "breakfast",
						foodId: "shipped:banana",
						servingIndex: 99,
						quantity: 2,
					},
				},
				ELICIT,
			),
			backend,
		);
		expect(reply.result?.inputRequests).toBeUndefined();
		expect(reply.result?.isError).toBe(true);
		expect(writes(calls)).toHaveLength(0);
	});

	it("shows the estimates in the log_custom_food question", async () => {
		const reply = await send<CallResult>(
			modern(
				"tools/call",
				{
					name: "log_custom_food",
					arguments: {
						idempotencyKey: "food-key-2",
						date: "2026-11-10",
						meal: "lunch",
						name: "Pho",
						portion: "1 bowl",
						energyKcal: 450,
						proteinG: 25,
						fibreG: 0,
						saltG: 3.5,
					},
				},
				ELICIT,
			),
		);
		expect(reply.result?.inputRequests?.confirm?.params.message).toBe(
			"Log Pho (1 bowl: 450 kcal, 25 g protein, 0 g fibre, 3.5 g salt) for lunch on 2026-11-10? These are estimates.",
		);
	});

	it("does not ask before tools that write what the user typed", async () => {
		const reply = await send<{
			tools: {
				name: string;
				inputSchema: { properties: Record<string, unknown> };
			}[];
		}>(modern("tools/list"));
		const confirming = reply.result?.tools
			.filter((tool) => "confirmed" in tool.inputSchema.properties)
			.map((tool) => tool.name)
			.sort();
		expect(confirming).toEqual([
			"create_combo",
			"log_combo",
			"log_custom_food",
			"log_food",
			"record_one_rep_max",
			"save_food_review",
			"update_combo",
		]);
	});
});
