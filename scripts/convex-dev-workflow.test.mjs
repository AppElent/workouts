import { readFileSync } from "node:fs";

// The Convex dev push (deployments 3.2.0, APP-1125, APP-1770): its own workflow
// that keeps the shared dev deployment on main and never touches the shipped
// deploys.
const read = (path) =>
	readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const workflow = read(".github/workflows/convex-dev.yml");
const deploy = read(".github/workflows/deploy.yml");
const deployWeb = read(".github/workflows/deploy-web.yml");
// Steps without comment lines, so the checks read only what runs.
const steps = workflow
	.slice(workflow.indexOf("    steps:"))
	.split("\n")
	.filter((line) => !line.trimStart().startsWith("#"))
	.join("\n");
const stepIndex = (marker) => {
	const index = steps.indexOf(marker);
	expect(index, marker).toBeGreaterThan(-1);
	return index;
};

describe("Convex dev workflow", () => {
	it("runs on backend pushes to main and manual dispatch only", () => {
		const on = workflow.slice(
			workflow.indexOf("\non:"),
			workflow.indexOf("\nconcurrency:"),
		);
		expect(on).toMatch(/push:\n\s+branches: \[main\]/);
		expect(on).toContain("workflow_dispatch:");
		expect(on).not.toMatch(/pull_request|workflow_run|schedule/);
		for (const path of [
			'"convex/**"',
			'"packages/core/**"',
			'"pnpm-lock.yaml"',
			'".github/workflows/convex-dev.yml"',
		])
			expect(on).toContain(path);
	});

	it("queues in its own group and never shares or cancels a shipped deploy", () => {
		// APP-2331: only a protected main joins deploy-dev; expressions compare
		// strings ignoring case, so a branch named `Main` gets its own group.
		const group = workflow.slice(
			workflow.indexOf("\nconcurrency:\n"),
			workflow.indexOf("\njobs:\n"),
		);
		expect(group).toContain(
			"github.ref == 'refs/heads/main' && github.ref_protected && 'deploy-dev' || format('dev-refused-{0}', github.run_id)",
		);
		expect(group).toContain("cancel-in-progress: false");
		expect(workflow).not.toMatch(
			/needs:|workflow_call|uses: \.\/\.github\/workflows/,
		);
		for (const shipped of [deploy, deployWeb]) {
			expect(shipped).not.toContain("deploy-dev");
			expect(shipped).not.toContain("convex-dev");
		}
	});

	it("deploys only from main, in the dev Environment, with the shared dev key", () => {
		expect(workflow).toMatch(/\n\s+environment: dev\n/);
		// APP-2331: checked in the shell, since an `if:` ignores case.
		expect(steps).toContain('if [ "$GITHUB_REF" != refs/heads/main ]; then');
		expect(steps).not.toContain("if: github.ref != 'refs/heads/main'");
		expect(steps).toMatch(
			/case "\$CONVEX_DEPLOY_KEY" in\n\s+"dev:colorless-sturgeon-704\|"\*\) ;;/,
		);
		expect(steps).toContain(
			"::error::CONVEX_DEPLOY_KEY in the dev Environment",
		);
		expect(steps).not.toMatch(/prod:\*\)|preview:\*\)/);
	});

	it("scopes the deploy key to the steps that use it and bounds the run", () => {
		const job = workflow.slice(
			workflow.indexOf("  push-dev:"),
			workflow.indexOf("    steps:"),
		);
		expect(job).not.toMatch(/\n {4}env:/);
		// 15 minutes for the push plus 30 for Run migrations (APP-1860).
		expect(job).toMatch(/\n {4}timeout-minutes: 45\n/);
		const keyed = [
			...steps.matchAll(
				/\n {6}- name: ([^\n]+)\n(?:(?! {6}- )[^\n]*\n)*? {10}CONVEX_DEPLOY_KEY: \$\{\{ secrets\.CONVEX_DEPLOY_KEY \}\}/g,
			),
		].map((match) => match[1]);
		expect(keyed).toEqual([
			"Check dev key",
			"Push functions to dev",
			"Run migrations",
			"Function spec",
		]);
		expect(workflow.match(/secrets\.CONVEX_DEPLOY_KEY/g)).toHaveLength(
			keyed.length,
		);
		const push = steps.slice(stepIndex("name: Push functions to dev"));
		expect(push.slice(0, push.indexOf("run:"))).toContain(
			"timeout-minutes: 10",
		);
	});

	it("blocks a re-run of an older commit after checkout and before the push", () => {
		const checkout = stepIndex("uses: actions/checkout@");
		const guard = stepIndex("name: Guard stale re-run");
		const setup = stepIndex("uses: ./.github/actions/setup");
		const push = stepIndex("run: pnpm exec convex deploy\n");
		expect(checkout).toBeLessThan(guard);
		expect(guard).toBeLessThan(setup);
		expect(guard).toBeLessThan(push);
		const step = steps.slice(guard, setup);
		expect(step).toMatch(/\n {8}if: github\.run_attempt != '1'\n/);
		expect(step).toContain("git fetch -q origin main");
		expect(step).toContain('if [ "$head" != "$GITHUB_SHA" ]; then');
		expect(step).toContain("exit 1");
	});

	it("checks the ref and key before installing, then pushes only functions and lists them", () => {
		const guard = stepIndex("name: Guard ref");
		const key = stepIndex("name: Check dev key");
		const checkout = stepIndex("uses: actions/checkout@");
		const setup = stepIndex("uses: ./.github/actions/setup");
		const build = stepIndex("run: pnpm build:packages");
		const push = stepIndex("run: pnpm exec convex deploy\n");
		const spec = stepIndex("name: Function spec");
		expect(guard).toBeLessThan(key);
		expect(key).toBeLessThan(checkout);
		expect(checkout).toBeLessThan(setup);
		expect(setup).toBeLessThan(build);
		expect(build).toBeLessThan(push);
		expect(push).toBeLessThan(spec);
		expect(steps.slice(spec)).toContain("shell: bash");
		expect(steps.slice(spec)).toContain("pnpm exec convex function-spec >");
		expect(steps.slice(spec)).toContain("jq -e '.functions | length'");
		expect(steps.slice(spec)).toContain('>> "$GITHUB_STEP_SUMMARY"');
		expect(steps.match(/convex deploy/g)).toHaveLength(1);
		expect(steps).not.toMatch(/--cmd|wrangler|CONVEX_DEPLOYMENT=/);
	});

	it("pins every action to a commit", () => {
		for (const [, ref] of workflow.matchAll(/uses: ([^\s]+)/g))
			if (!ref.startsWith("./")) expect(ref).toMatch(/@[0-9a-f]{40}$/);
	});
});
