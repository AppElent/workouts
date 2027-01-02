import type { Messages } from "../en";
import { account } from "./account";
import { auth } from "./auth";
import { checkIn } from "./check-in";
import { common } from "./common";
import { errors } from "./errors";
import { exercise } from "./exercise";
import { hosted } from "./hosted";
import { intro } from "./intro";
import { legal } from "./legal";
import { mcpViews } from "./mcp-views";
import { nav } from "./nav";
import { progress } from "./progress";
import { rotation } from "./rotation";
import { routines } from "./routines";
import { session } from "./session";
import { shell } from "./shell";
import { testData } from "./test-data";
import { train } from "./train";
import { whatsNew } from "./whats-new";
import { wods } from "./wods";

export const nl = {
	account,
	auth,
	checkIn,
	common,
	errors,
	exercise,
	hosted,
	intro,
	legal,
	mcpViews,
	nav,
	progress,
	rotation,
	routines,
	session,
	shell,
	testData,
	train,
	whatsNew,
	wods,
} satisfies Messages;
