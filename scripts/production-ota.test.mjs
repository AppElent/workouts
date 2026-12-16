import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("passes the Android matrix flag to the production runtime check", () => {
	const workflow = readFileSync(
		new URL(
			"../.github/workflows/mobile-update-production.yml",
			import.meta.url,
		),
		"utf8",
	);
	const jobEnv = workflow.split("\n    env:\n")[1]?.split("\n    steps:")[0];
	expect(jobEnv).toMatch(
		/^ {6}ANDROID_ENABLED: \$\{\{ vars\.ANDROID_ENABLED \}\}$/m,
	);
});
