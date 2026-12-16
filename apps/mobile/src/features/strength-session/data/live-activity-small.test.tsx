/** The Smart Stack's `.small` layout (APP-1183), run as the extension does. */
import * as ui from "@expo/ui/swift-ui";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { Fragment, jsx, jsxs } from "react/jsx-runtime";
import { sessionLiveActivityLayout } from "./live-activity-layout";
import type { LiveActivityProps } from "./live-activity-props";

const modifiers = jest.requireMock<Record<string, unknown>>(
	"@expo/ui/swift-ui/modifiers",
);

const frame = modifiers.frame as (params: object) => unknown;

/** See `live-activity-layout.test.tsx`: the source string, UI as globals. */
function smallOf(props: LiveActivityProps, isStale = false): ReactNode {
	const scope = { ...ui, _jsx: jsx, _jsxs: jsxs, _Fragment: Fragment };
	const modifierScope = new Proxy(
		{},
		{
			has: (_target, name) =>
				typeof name === "string" && name !== "scope" && !(name in globalThis),
			get: (_target, name) =>
				typeof name === "string" ? modifiers[name] : undefined,
		},
	);
	const layout = new Function(
		"modifiers",
		"scope",
		`with (modifiers) with (scope) return (${sessionLiveActivityLayout as unknown as string});`,
	)(modifierScope, scope) as (
		props: unknown,
		environment: unknown,
	) => Record<string, ReactNode>;
	return layout(props, { isStale }).bannerSmall;
}

/** Every text in the tree, without the masks; a timer reads as `<timer>` or `<countdown>`. */
function textsOf(node: ReactNode): string[] {
	if (Array.isArray(node)) return node.flatMap(textsOf);
	if (!isValidElement(node)) return [];
	const { type, props } = node as unknown as {
		type: unknown;
		props: Record<string, ReactNode>;
	};
	if (type === ui.Mask.Content) return [];
	if (type !== ui.Text) return textsOf(props.children);
	if (props.date) return ["<timer>"];
	if (props.timerInterval) return ["<countdown>"];
	return [String(props.children)];
}

/** Each masked view's texts, with the timer that masks it. */
function masksOf(node: ReactNode): { texts: string[]; mask: unknown }[] {
	if (Array.isArray(node)) return node.flatMap(masksOf);
	if (!isValidElement(node)) return [];
	const children = (node.props as { children?: ReactNode }).children;
	if (node.type !== ui.Mask) return masksOf(children);
	const parts = [children].flat() as ReactElement<{ children: ReactElement }>[];
	const content = parts.find((part) => part.type === ui.Mask.Content);
	const mask = content?.props.children as ReactElement<{
		timerInterval: { lower: Date; upper: Date };
		countsDown: boolean;
	}>;
	return [
		{
			texts: textsOf(parts.filter((part) => part !== content)),
			mask: {
				isText: mask.type === ui.Text,
				from: mask.props.timerInterval.lower.getTime(),
				to: mask.props.timerInterval.upper.getTime(),
				countsDown: mask.props.countsDown,
			},
		},
	];
}

/** The modifiers on the "Rest over" text. */
function overModifiersOf(node: ReactNode): unknown[] {
	if (Array.isArray(node)) return node.flatMap(overModifiersOf);
	if (!isValidElement(node)) return [];
	const props = node.props as { children?: ReactNode; modifiers?: unknown[] };
	if (node.type === ui.Text && props.children === resting.labels.restOver)
		return props.modifiers ?? [];
	return overModifiersOf(props.children);
}

const T0 = 1_700_000_000_000;
const resting: LiveActivityProps = {
	title: "Push A",
	exercise: "Bankdrukken",
	setLine: "Set 3 van 4",
	loadLine: "80 kg × 8",
	startedAt: T0 - 600_000,
	restEndsAt: T0 + 72_000,
	restFrom: T0,
	restOver: false,
	labels: { rest: "Rust", restOver: "Rust voorbij", next: "Hierna" },
	colors: { bg: "#000", accent: "#cf0", text: "#fff", muted: "#999" },
};
const NEXT = "Hierna: Bankdrukken 80 kg × 8";

describe("bannerSmall", () => {
	it("carries the countdown and the over text during a rest", () => {
		expect(textsOf(smallOf(resting))).toEqual([
			"Push A",
			"<timer>",
			"Rust",
			"<countdown>",
			"Rust voorbij",
			NEXT,
		]);
	});

	// The app may be suspended when the rest ends. watchOS ignores the phone's
	// `luminanceToAlpha` gate, so a digit that flips at the end is the mask: an
	// open "0" hides its text, a solid "1" shows it.
	it("swaps them at the rest's end without an update", () => {
		const to = resting.restEndsAt as number;
		const from = to - 1000;
		expect(masksOf(smallOf(resting))).toEqual([
			{
				texts: ["Rust", "<countdown>"],
				mask: { isText: true, from, to, countsDown: true },
			},
			{
				texts: ["Rust voorbij"],
				mask: { isText: true, from, to, countsDown: false },
			},
		]);
	});

	it("needs no mask once the rest is over or when not resting", () => {
		for (const node of [
			smallOf(resting, true),
			smallOf({ ...resting, restEndsAt: null, restOver: true }),
			smallOf({ ...resting, restEndsAt: null }),
		]) {
			expect(masksOf(node)).toEqual([]);
		}
	});

	it("says the rest is over, from the app or the stale date", () => {
		const over = ["Push A", "<timer>", "Rust voorbij", NEXT];
		expect(
			textsOf(smallOf({ ...resting, restEndsAt: null, restOver: true })),
		).toEqual(over);
		expect(textsOf(smallOf(resting, true))).toEqual(over);
	});

	// Without its own height the line shrinks once the countdown is gone, and the
	// card jumps when the phone's update arrives (APP-1756).
	it("keeps the over text's line the same height after the rest", () => {
		const during = overModifiersOf(smallOf(resting));
		expect(during).toContainEqual(frame({ height: 29 }));
		expect(overModifiersOf(smallOf(resting, true))).toEqual(during);
		expect(
			overModifiersOf(
				smallOf({ ...resting, restEndsAt: null, restOver: true }),
			),
		).toEqual(during);
	});

	it("shows the current set between rests, and nothing for an empty session", () => {
		const working = { ...resting, restEndsAt: null };
		expect(textsOf(smallOf(working))).toEqual([
			"Push A",
			"<timer>",
			"Bankdrukken 80 kg × 8",
		]);
		expect(
			textsOf(smallOf({ ...working, exercise: null, loadLine: null })),
		).toEqual(["Push A", "<timer>"]);
	});
});
