import { isAppErrorCode, parseConvexError } from "@foundry/core";
import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import {
	acceptedContent,
	CLIENT_CAPABILITIES_META_KEY,
	type ClientCapabilities,
	inputRequired,
	inputResponse,
	type McpServer,
	type ServerContext,
	type ToolAnnotations,
} from "@modelcontextprotocol/server";
import * as Sentry from "@sentry/cloudflare";
import type {
	FunctionArgs,
	FunctionReference,
	FunctionReturnType,
} from "convex/server";
import { z } from "zod";
import { errors } from "#/lib/i18n/messages/en/errors";
import { MCP_SCOPES, type McpAccess } from "../auth";
import { type ViewName, viewUri } from "../views/types";

/** The Convex calls tools make, as the signed-in user. ConvexHttpClient fits. */
export type FoundryBackend = {
	query<Query extends FunctionReference<"query">>(
		query: Query,
		args: FunctionArgs<Query>,
	): Promise<FunctionReturnType<Query>>;
	mutation<Mutation extends FunctionReference<"mutation">>(
		mutation: Mutation,
		args: FunctionArgs<Mutation>,
	): Promise<FunctionReturnType<Mutation>>;
};

export type ToolContext = {
	backend: FoundryBackend;
	access: McpAccess;
	/** This endpoint's URL as the client sees it (the OAuth resource). */
	endpointUrl: string;
	/** Fetches the OAuth userinfo document for the caller's token. */
	userInfo: () => Promise<Record<string, unknown> | undefined>;
	now: () => Date;
};

type Shape = Record<string, z.ZodType>;

type ToolDefinition<Input extends Shape> = {
	name: string;
	title: string;
	description: string;
	input: Input;
	/** Read tools need foundry:read; write tools need foundry:write. */
	access: "read" | "write";
	annotations?: Omit<ToolAnnotations, "title" | "readOnlyHint">;
	/** Hosts with MCP Apps render this view with the result. */
	view?: ViewName;
	/**
	 * Extra tool `_meta` next to `ui.resourceUri`, such as Claude's
	 * `openai/ui` entry points. Also used for app-only visibility.
	 */
	meta?: Record<string, unknown>;
	/**
	 * The text half of the result, when the full JSON is too much to read. The
	 * structured result is unchanged; views and clients that want it still get it.
	 */
	summary?: (value: never) => string;
	/** Read a completed write before rebuilding a confirmation from mutable data. */
	replay?: (
		args: z.infer<z.ZodObject<Input>>,
		context: ToolContext,
	) => Promise<unknown | undefined>;
	/**
	 * Writes whose values an agent often infers. Where the client supports
	 * form elicitation, the user confirms this message before anything is
	 * saved, unless the agent passes `confirmed: true`. Other clients write
	 * on the first call; the instructions tell the agent to confirm in chat.
	 */
	confirm?: (
		args: z.infer<z.ZodObject<Input>>,
		context: ToolContext,
	) => Promise<string> | string;
	run: (
		args: z.infer<z.ZodObject<Input>>,
		context: ToolContext,
	) => Promise<unknown>;
};

export type AnyToolDefinition = ToolDefinition<Shape>;

export function defineTool<Input extends Shape>(
	definition: ToolDefinition<Input>,
): AnyToolDefinition {
	return definition as unknown as AnyToolDefinition;
}

const confirmedInput = z
	.boolean()
	.optional()
	.describe(
		"true only when the user stated or already approved every value. Leave it out when you inferred any value; clients that support it then ask the user before saving.",
	);

const CONFIRM_KEY = "confirm";
const confirmAnswer = z.object({ save: z.boolean() });
const confirmRequest = {
	type: "object" as const,
	properties: {
		save: {
			type: "boolean" as const,
			title: "Save to Foundry",
			default: true,
		},
	},
	required: ["save"],
};

/**
 * Form elicitation on protocol revision 2026-07-28, read from the request's
 * own capabilities. An empty `elicitation` object means form mode. The
 * stateless 2025 fallback has no capabilities and no way to elicit.
 */
export function supportsFormElicitation(ctx: ServerContext | undefined) {
	const envelope = ctx?.mcpReq.envelope as
		| Record<string, ClientCapabilities | undefined>
		| undefined;
	const elicitation = envelope?.[CLIENT_CAPABILITIES_META_KEY]?.elicitation;
	if (!elicitation) return false;
	return elicitation.form !== undefined || elicitation.url === undefined;
}

/** Registers only the tools the token's scopes allow. */
export function registerTools(
	server: McpServer,
	tools: readonly AnyToolDefinition[],
	context: ToolContext,
) {
	for (const tool of tools) {
		const scope = tool.access === "read" ? MCP_SCOPES.read : MCP_SCOPES.write;
		if (!context.access.scopes.has(scope)) continue;
		const config = {
			title: tool.title,
			description: tool.description,
			inputSchema: tool.confirm
				? { ...tool.input, confirmed: confirmedInput }
				: tool.input,
			annotations: {
				title: tool.title,
				readOnlyHint: tool.access === "read",
				openWorldHint: false,
				...(tool.access === "write"
					? { destructiveHint: false, idempotentHint: false }
					: {}),
				...tool.annotations,
			},
		};
		const callback = async (args: unknown, ctx?: ServerContext) => {
			const { confirmed, ...input } = args as Record<string, unknown>;
			if (tool.replay) {
				try {
					const previous = await tool.replay(input as never, context);
					if (previous !== undefined)
						return toolResult(previous, tool.summary?.(previous as never));
				} catch (error) {
					return toolError(error);
				}
			}
			if (tool.confirm && confirmed !== true && supportsFormElicitation(ctx)) {
				const answer = inputResponse(ctx?.mcpReq.inputResponses, CONFIRM_KEY);
				if (answer.kind === "missing") {
					let message: string;
					try {
						message = await tool.confirm(input as never, context);
					} catch (error) {
						return toolError(error);
					}
					return inputRequired({
						inputRequests: {
							[CONFIRM_KEY]: inputRequired.elicit({
								mode: "form",
								message,
								requestedSchema: confirmRequest,
							}),
						},
					});
				}
				const accepted = acceptedContent(
					ctx?.mcpReq.inputResponses,
					CONFIRM_KEY,
					confirmAnswer,
				);
				if (accepted?.save !== true) return notSaved();
			}
			try {
				const value = await tool.run(input as never, context);
				return toolResult(value, tool.summary?.(value as never));
			} catch (error) {
				return toolError(error);
			}
		};
		if (tool.view) {
			registerAppTool(
				server,
				tool.name,
				{
					...config,
					_meta: {
						...tool.meta,
						ui: { resourceUri: viewUri(tool.view) },
					},
				},
				callback,
			);
		} else {
			server.registerTool(tool.name, { ...config, _meta: tool.meta }, callback);
		}
	}
}

/** The user declined or cancelled the confirmation: nothing was written. */
function notSaved() {
	return toolResult(
		{ saved: false },
		"Not saved: the user did not confirm. Ask what to change.",
	);
}

/** Errors a tool raises on purpose; their message is safe to show. */
export class ToolInputError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ToolInputError";
	}
}

export function toolResult(value: unknown, summary?: string) {
	const structured =
		value && typeof value === "object" && !Array.isArray(value)
			? (value as Record<string, unknown>)
			: { result: value };
	return {
		content: [
			{ type: "text" as const, text: summary ?? JSON.stringify(structured) },
		],
		structuredContent: structured,
	};
}

/**
 * What the agent reads about a failed Convex call: the server's own text, else
 * the English words for its code, else the code and field themselves.
 */
function convexErrorText(error: unknown): string | undefined {
	if (!(error instanceof Error)) return undefined;
	// A plain error's text is internal unless Convex wrapped a thrown message.
	if (error.name !== "ConvexError" && !error.message.includes("Uncaught "))
		return undefined;
	const { code, message } = parseConvexError(error);
	if (message && message !== code) return message;
	if (!code) return undefined;
	const data = (error as { data?: { field?: unknown } }).data;
	const field = typeof data?.field === "string" ? ` (${data.field})` : "";
	const words = isAppErrorCode(code) ? errors[code as keyof typeof errors] : "";
	return words ? `${words}${field}` : `Foundry refused this: ${code}${field}.`;
}

export function toolError(error: unknown) {
	if (error instanceof ToolInputError) return errorResult(error.message);
	// A ConvexError is the app refusing on purpose; anything else is a fault.
	if (!(error instanceof Error && error.name === "ConvexError"))
		Sentry.captureException(error, { tags: { operation: "mcp.tool" } });
	return errorResult(
		convexErrorText(error) ?? "The Foundry tool failed.",
		error instanceof Error && error.name === "ConvexError"
			? parseConvexError(error).code
			: undefined,
	);
}

/** `code` lets a view tell failures apart without matching on the words. */
function errorResult(message: string, code?: string) {
	return {
		isError: true,
		content: [{ type: "text" as const, text: message }],
		...(code ? { structuredContent: { error: { code } } } : {}),
	};
}

/**
 * Public shape for a Convex document: `_id` becomes `id`; owner and system
 * bookkeeping fields are dropped. Applied recursively.
 */
export function publicDoc<T>(value: T): unknown {
	if (Array.isArray(value)) return value.map(publicDoc);
	if (!value || typeof value !== "object") return value;
	const out: Record<string, unknown> = {};
	for (const [key, field] of Object.entries(value)) {
		if (key === "userId" || key === "_creationTime" || key === "subject")
			continue;
		out[key === "_id" ? "id" : key] = publicDoc(field);
	}
	return out;
}

export function isoDate(ms: number | undefined): string | undefined {
	return typeof ms === "number" ? new Date(ms).toISOString() : undefined;
}

/** `YYYY-MM-DD` in UTC; tools accept explicit dates for local days. */
export function today(now: Date): string {
	return now.toISOString().slice(0, 10);
}

export function parseTimestamp(value: string | undefined, label: string) {
	if (value === undefined) return undefined;
	const ms = Date.parse(value);
	if (Number.isNaN(ms))
		throw new ToolInputError(`${label} must be an ISO 8601 date or time.`);
	return ms;
}
