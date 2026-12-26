import { McpServer } from "@modelcontextprotocol/server";
import { skillCatalogFor } from "./skills";
import { accountTools } from "./tools/account";
import { activityTools } from "./tools/activities";
import { comboTools } from "./tools/combos";
import {
	type AnyToolDefinition,
	registerTools,
	type ToolContext,
} from "./tools/define";
import { nutritionTools } from "./tools/nutrition";
import { strengthTools } from "./tools/strength";
import { viewTools } from "./tools/views";
import { registerViewResources } from "./views/resources";

export const FOUNDRY_MCP_TOOLS: readonly AnyToolDefinition[] = [
	...accountTools,
	...activityTools,
	...strengthTools,
	...nutritionTools,
	...comboTools,
	...viewTools,
];

/** General rules only; workflows live in the skills under `./skills`. */
export const INSTRUCTIONS = `Foundry is the user's personal training and nutrition tracker.
- Activities are Strength Sessions, Runs, and Rides; list_activities spans all of them.
- IDs come from list and search tools; never invent them.
- Dates for nutrition are the user's local calendar day (YYYY-MM-DD). Times are ISO 8601.
- Create tools that take an idempotencyKey need a fresh UUID per intended write; reuse it only to retry that same write.
- Foundry's skills cover planning and logging trainings, logging food, and reviewing progress; load the matching one first.
- Confirm with the user before logging anything they did not clearly ask for, and confirm values you inferred (portions, nutrients, loads) before you save them, unless the client asks the user for you. Agents cannot delete data; deletions happen in the app.`;

export async function createFoundryMcpServer(
	context: ToolContext,
): Promise<McpServer> {
	const server = new McpServer(
		{ name: "foundry", title: "Foundry", version: "1.1.0" },
		{ instructions: INSTRUCTIONS },
	);
	registerTools(server, FOUNDRY_MCP_TOOLS, context);
	registerViewResources(server, context);
	const skills = skillCatalogFor(context.access.scopes);
	if (skills) (await skills).attach(server);
	return server;
}
