import viteReact from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";
import { foundryMcpViews } from "./src/lib/mcp/views/vitePlugin.ts";

export default defineConfig({
	plugins: [viteReact(), foundryMcpViews()],
	resolve: { tsconfigPaths: true },
	test: {
		globals: true,
		// Agents run suites in parallel worktrees; uncapped, they exhaust the Mac's
		// memory (APP-852). CI keeps Vitest's default.
		maxWorkers: process.env.CI ? undefined : "25%",
		// Nested worktrees carry their own sources and node_modules.
		exclude: [...configDefaults.exclude, "**/.worktrees/**", "**/.claude/**"],
		projects: [
			{
				extends: true,
				test: {
					name: "scripts",
					include: [
						"scripts/**/*.test.mjs",
						"scripts/**/*.test.ts",
						"apps/mobile/scripts/**/*.test.mjs",
					],
					environment: "node",
					globals: true,
				},
			},
			{
				extends: true,
				test: {
					name: "convex",
					include: ["convex/**/*.test.ts"],
					environment: "edge-runtime",
					globals: true,
				},
			},
			{
				extends: true,
				test: {
					name: "app",
					include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
					environment: "jsdom",
					globals: true,
				},
			},
			{
				extends: true,
				test: {
					name: "core",
					include: ["packages/core/src/**/*.test.ts"],
					environment: "node",
					globals: true,
				},
			},
		],
	},
});
