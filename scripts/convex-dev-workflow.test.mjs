import { readFileSync } from "node:fs";

// The Convex dev push (deployments 1.5.0, APP-1125): its own workflow that
// keeps the shared dev deployment on main and never touches the shipped deploys.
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
		expect(workflow).toMatch(
			/concurrency:\n\s+group: deploy-dev\n\s+cancel-in-progress: false/,
		);
		expect(workflow).not.toMatch(
			/needs:|workflow_call|uses: \.\/\.github\/workflows/,
		);
		for (const shipped of [deploy, deployWeb]) {
			expect(shipped).not.toContain("deploy-dev");
			expect(shipped).not.toContain("convex-dev");
		}
	});

	it("deploys only from main, in the dev Environment, with a dev: key", () => {
		expect(workflow).toMatch(/\n\s+environment: dev\n/);
		expect(workflow).toMatch(
			/CONVEX_DEPLOY_KEY: \$\{\{ secrets\.CONVEX_DEPLOY_KEY \}\}/,
		);
		expect(steps).toContain("if: github.ref != 'refs/heads/main'");
		expect(steps).toMatch(/case "\$CONVEX_DEPLOY_KEY" in\n\s+dev:\*\) ;;/);
		expect(steps).toContain(
			"::error::CONVEX_DEPLOY_KEY in the dev Environment",
		);
		expect(steps).not.toMatch(/prod:\*\)|preview:\*\)/);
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
		expect(steps.slice(spec)).toContain("pnpm exec convex function-spec >");
		expect(steps.slice(spec)).toContain('>> "$GITHUB_STEP_SUMMARY"');
		expect(steps.match(/convex deploy/g)).toHaveLength(1);
		expect(steps).not.toMatch(/--cmd|wrangler|CONVEX_DEPLOYMENT=/);
	});

	it("pins every action to a commit", () => {
		for (const [, ref] of workflow.matchAll(/uses: ([^\s]+)/g))
			if (!ref.startsWith("./")) expect(ref).toMatch(/@[0-9a-f]{40}$/);
	});
});
