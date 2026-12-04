import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { darkColors, lightColors } from "../theme/tokens";
import { stackChrome } from "./stack-chrome";

const root = join(__dirname, "../..");

function sources(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return sources(path);
		return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
			? [path]
			: [];
	});
}

describe("navigation chrome follows the accent rule (APP-1228)", () => {
	it.each([
		["dark", darkColors],
		["light", lightColors],
	])("keeps %s titles in the text token and lime on actions", (_, colors) => {
		const chrome = stackChrome(colors);
		expect(chrome.headerTitleStyle.color).toBe(colors.text);
		expect(chrome.headerLargeTitleStyle.color).toBe(colors.text);
		expect(chrome.headerTintColor).toBe(colors.accent);
	});

	it("leaves the header tint to stackChrome, which pairs it with a text-colored title", () => {
		const tinted = [
			...sources(join(root, "app")),
			...sources(join(root, "src")),
		]
			.filter((path) => readFileSync(path, "utf8").includes("headerTintColor"))
			.map((path) => relative(root, path));
		expect(tinted).toEqual(["src/ui/stack-chrome.ts"]);
	});
});
