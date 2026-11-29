import type { Messages } from "../en";
import { account } from "./account";
import { auth } from "./auth";
import { common } from "./common";
import { errors } from "./errors";
import { exercise } from "./exercise";
import { hosted } from "./hosted";
import { legal } from "./legal";
import { mcpViews } from "./mcp-views";
import { nav } from "./nav";
import { shell } from "./shell";
import { testData } from "./test-data";
import { wods } from "./wods";

export const nl = {
	account,
	auth,
	common,
	errors,
	exercise,
	hosted,
	legal,
	mcpViews,
	nav,
	shell,
	testData,
	wods,
} satisfies Messages;
