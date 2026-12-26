import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const workflow = readFileSync(
	".github/workflows/mobile-update-production.yml",
	"utf8",
);
const publish = [
	"eas update",
	"Record confirmed publication",
	"Move production tag",
]
	.map(
		(name) =>
			workflow
				.split(`name: ${name}`)[1]
				.split("run: |")[1]
				.split("\n      - ")[0],
	)
	.join("\n");
const tag = "ota-production-ios";

describe("production OTA tag recovery", () => {
	it.each([
		["publish fails", false, 0, "original"],
		["first push rejected", true, 2, "published"],
		["first reply lost", true, 2, "published"],
		["all pushes rejected", false, 3, "original"],
		["another writer", false, 3, "other"],
	])("%s", (scenario, success, attempts, expected) => {
		const cwd = mkdtempSync(join(tmpdir(), "ota-tag-"));
		try {
			const env = {
				PATH: process.env.PATH,
				GIT_CONFIG_GLOBAL: "/dev/null",
				GIT_CONFIG_NOSYSTEM: "1",
				GIT_ALLOW_PROTOCOL: "file",
			};
			const git = (...args) =>
				execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();
			git("init", "-q");
			git("init", "-q", "--bare", "remote.git");
			git("remote", "add", "origin", "./remote.git");
			const commit = (name) => {
				git(
					"-c",
					"user.name=Test",
					"-c",
					"user.email=test@example.org",
					"commit",
					"-qm",
					name,
					"--allow-empty",
				);
				return git("rev-parse", "HEAD");
			};
			const original = commit("original");
			git("tag", tag);
			const other = commit("other");
			const published = commit("published");
			git(
				"push",
				"-q",
				"origin",
				`${scenario === "another writer" ? other : original}:refs/tags/${tag}`,
			);
			const stub = (name, body) =>
				writeFileSync(join(cwd, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
			stub("node", 'echo publish >> calls; [ "$SCENARIO" != "publish fails" ]');
			stub("jq", "echo 1.0.0");
			stub("sleep", "exit 0");
			stub(
				"git",
				`
				PATH="$REAL_PATH"
				if [ "$1" = push ]; then
					echo push >> calls
					[ "$SCENARIO" != "all pushes rejected" ] || exit 1
					if [ ! -f attempted ]; then
						touch attempted
						case "$SCENARIO" in
							"first push rejected") exit 1 ;;
							"first reply lost") git "$@" && exit 1 ;;
						esac
					fi
				fi
				exec git "$@"`,
			);
			const result = spawnSync("/bin/bash", ["-e", "-c", publish], {
				cwd,
				encoding: "utf8",
				env: {
					...env,
					PATH: `${cwd}:${env.PATH}`,
					REAL_PATH: env.PATH,
					SCENARIO: scenario,
					COMMIT: published,
					PREVIOUS: original,
					RUNNER_TEMP: cwd,
					TAG: tag,
					PLATFORM: "ios",
					CHANNEL: "production",
					GITHUB_STEP_SUMMARY: join(cwd, "summary"),
				},
			});
			expect(result.status === 0, result.stderr).toBe(success);
			expect(
				readFileSync(join(cwd, "calls"), "utf8").trim().split("\n"),
			).toEqual(["publish", ...Array(attempts).fill("push")]);
			expect(git("--git-dir=remote.git", "rev-parse", `refs/tags/${tag}`)).toBe(
				{ original, other, published }[expected],
			);
			if (!success && attempts) {
				const summary = readFileSync(join(cwd, "summary"), "utf8");
				expect(summary).toContain(published);
				expect(summary).toContain(tag);
				expect(summary).toContain("Do not republish");
			}
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});
});
