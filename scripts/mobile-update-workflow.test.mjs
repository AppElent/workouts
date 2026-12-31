import { spawnSync } from "node:child_process";
import {
	chmodSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Preview OTA (APP-2370): the publisher installs dependencies with read-only
// contents and no persisted credentials; only the dependency-free `tag` job
// moves ota-preview, after GitHub confirms this attempt's release steps.
const workflow = readFileSync(".github/workflows/mobile-update.yml", "utf8");
const [publisher, writer] = workflow.split("\n  tag:\n");
const confirm = writer
	.split("name: Confirm release steps in this attempt")[1]
	.split("run: |")[1]
	.split("\n      - ")[0]
	.replace(/^ {10}/gm, "");
const RELEASE_STEPS = [
	"Changed since last publish",
	"Production Convex has this commit",
	"Match fingerprints",
	"eas update",
];

// Runs the confirm step against a fake `gh` that prints `jobs` as the
// attempt's jobs listing.
function runConfirm(jobs) {
	const dir = mkdtempSync(join(tmpdir(), "preview-tag-"));
	try {
		writeFileSync(join(dir, "jobs.json"), JSON.stringify({ jobs }));
		writeFileSync(
			join(dir, "gh"),
			`#!/bin/sh\ncat "${join(dir, "jobs.json")}"\n`,
		);
		chmodSync(join(dir, "gh"), 0o755);
		return spawnSync("bash", ["-e", "-c", confirm], {
			encoding: "utf8",
			env: {
				...process.env,
				PATH: `${dir}:${process.env.PATH}`,
				PUBLISH_JOB: "publish",
				GITHUB_REPOSITORY: "o/r",
				GITHUB_RUN_ID: "1",
				GITHUB_RUN_ATTEMPT: "1",
			},
		});
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

const job = (name, conclusion = () => "success") => ({
	name,
	steps: ["Guard ref", ...RELEASE_STEPS].map((step) => ({
		name: step,
		conclusion: conclusion(step),
	})),
});

describe("Mobile Update (preview) workflow", () => {
	it("keeps the publisher read-only and leaves tag writes to the tag job", () => {
		expect(publisher).toMatch(/ {4}permissions:\n {6}contents: read\n/);
		expect(publisher).toContain("persist-credentials: false");
		expect(publisher).not.toMatch(/git (tag|push)/);
		expect(writer).toContain("contents: write");
		expect(writer).toContain("persist-credentials: false");
		expect(writer).not.toMatch(/pnpm|setup\b|node /);
		expect(writer).toContain('"$GITHUB_REF" != refs/heads/main');
	});

	it("moves the tag only after a publication in this attempt", () => {
		expect(writer).toContain("needs.publish.result == 'success'");
		expect(writer).toContain(
			"needs.publish.outputs.attempt == github.run_attempt",
		);
		// The attempt output is written only by a successful eas update.
		const easUpdate = publisher.split("name: eas update")[1];
		expect(easUpdate).toContain('echo "attempt=$GITHUB_RUN_ATTEMPT"');
	});

	it.each([
		["publication from Deploy", [job("mobile-preview / publish")], true],
		["manual publication", [job("publish")], true],
		[
			"skipped eas update",
			[job("publish", (s) => (s === "eas update" ? "skipped" : "success"))],
			false,
		],
		[
			"failed Convex check",
			[
				job("publish", (s) =>
					s === "Production Convex has this commit" ? "failure" : "success",
				),
			],
			false,
		],
		["no publisher", [job("tag")], false],
		["two publishers", [job("publish"), job("a / publish")], false],
	])("accepts a %s: %s", (_, jobs, ok) => {
		expect(runConfirm(jobs).status === 0).toBe(ok);
	});
});
