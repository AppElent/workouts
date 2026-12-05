import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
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

const appSources = () => [
	...sources(join(root, "app")),
	...sources(join(root, "src")),
];

type JsxTag = ts.JsxElement | ts.JsxSelfClosingElement;

function opening(node: JsxTag) {
	return ts.isJsxElement(node) ? node.openingElement : node;
}

function tagName(node: JsxTag) {
	return opening(node).tagName.getText();
}

function attribute(node: JsxTag, name: string) {
	return opening(node).attributes.properties.find(
		(prop): prop is ts.JsxAttribute =>
			ts.isJsxAttribute(prop) && prop.name.getText() === name,
	);
}

/**
 * The buttons and menus a header `Stack.Toolbar` (placement left or right)
 * turns into native bar button items: every `Stack.Toolbar.Button` or
 * `Stack.Toolbar.Menu` inside it that is not itself inside a menu.
 */
function headerBarItems(path: string) {
	const file = ts.createSourceFile(
		path,
		readFileSync(path, "utf8"),
		ts.ScriptTarget.Latest,
		true,
		ts.ScriptKind.TSX,
	);
	const items: { where: string; tint?: string }[] = [];
	const collect = (node: ts.Node) => {
		if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
			const name = tagName(node);
			if (name === "Stack.Toolbar.Menu" || name === "Stack.Toolbar.Button") {
				const { line } = file.getLineAndCharacterOfPosition(node.getStart());
				items.push({
					where: `${relative(root, path)}:${line + 1}`,
					tint: attribute(node, "tintColor")?.initializer?.getText(),
				});
				return; // a menu's children are menu entries, not bar items
			}
		}
		ts.forEachChild(node, collect);
	};
	const visit = (node: ts.Node) => {
		if (
			(ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) &&
			tagName(node) === "Stack.Toolbar"
		) {
			const placement = attribute(node, "placement")?.initializer?.getText();
			if (placement === '"left"' || placement === '"right"') {
				ts.forEachChild(node, collect);
				return;
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(file);
	return items;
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
		const tinted = appSources()
			.filter((path) => readFileSync(path, "utf8").includes("headerTintColor"))
			.map((path) => relative(root, path));
		expect(tinted).toEqual(["src/ui/stack-chrome.ts"]);
	});

	// iOS 26 ignores the navigation bar's tint on Liquid Glass bar items, so
	// `headerTintColor` no longer reaches them (APP-1289): an item without its
	// own `tintColor` draws in the text colour. Every header item names its tint.
	it("tints every native header bar item itself, in the accent unless it says why not", () => {
		const items = appSources().flatMap(headerBarItems);
		expect(items.length).toBeGreaterThan(0);
		expect(
			items.filter((item) => !item.tint).map((item) => item.where),
		).toEqual([]);
		const otherTints = items
			.filter((item) => item.tint && item.tint !== "{colors.accent}")
			.map((item) => `${item.where.replace(/:\d+$/, "")} ${item.tint}`);
		expect(otherTints).toEqual([
			// The filled Finish button: lime fill, dark ink.
			"src/features/strength-session/strength-session-screen.tsx {colors.accentFill}",
			// The exercise editor's Cancel, quieter than its Save.
			"src/features/training/exercises/exercise-editor-form.tsx {colors.textMuted}",
		]);
	});
});
