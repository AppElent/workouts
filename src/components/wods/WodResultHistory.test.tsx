import type { Doc } from "@convex/_generated/dataModel";
import { scoreRank } from "@foundry/core";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { cloneElement, type ReactElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { LocaleProvider } from "#/lib/i18n";
import {
	WodResultHistory,
	wodRankTickFormatter,
	wodTooltipValue,
} from "./WodResultHistory";

// jsdom has no layout, so give the chart a fixed size.
vi.mock("recharts", async (importOriginal) => ({
	...(await importOriginal<typeof import("recharts")>()),
	ResponsiveContainer: ({
		children,
	}: {
		children: ReactElement<{ width: number; height: number }>;
	}) => cloneElement(children, { width: 400, height: 192 }),
}));

afterEach(cleanup);

function renderHistory(
	type: Doc<"wods">["type"],
	scores: Partial<Doc<"wodResults">>[],
) {
	const results = scores.map((score, i) => ({
		_id: `result-${i}`,
		date: Date.UTC(2026, 0, i + 1, 12),
		rxScaled: "rx",
		...score,
	})) as Doc<"wodResults">[];
	return render(
		<LocaleProvider initialLocale="en">
			<WodResultHistory type={type} results={results} />
		</LocaleProvider>,
	).container;
}

function yAxisLabels(container: HTMLElement) {
	return [
		...container.querySelectorAll(
			".recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value",
		),
	].map((tick) => tick.textContent);
}

function hoverLabel(container: HTMLElement) {
	const chart = container.querySelector(".recharts-wrapper") as HTMLElement;
	fireEvent.mouseMove(chart, { clientX: 390, clientY: 80 });
	return container.querySelector(".recharts-tooltip-item")?.textContent;
}

// APP-1356: For Time ranks are negative seconds and read as "-363" on the axis.
it("labels For Time ranks as clock times", () => {
	const format = wodRankTickFormatter("forTime");
	expect(format(-363)).toBe("6:03");
	expect(format(-360)).toBe("6:00");
	expect(format(-600)).toBe("10:00");
	expect(format(scoreRank("forTime", { timeSeconds: 480 }))).toBe("8:00");
});

it("labels capped For Time ranks as capped reps, never as a time", () => {
	const format = wodRankTickFormatter("forTime");
	const capped = (reps: number) =>
		scoreRank("forTime", { timeCapped: true, reps });
	expect(format(capped(0))).toBe("CAP+0");
	expect(format(capped(12))).toBe("CAP+12");
	// Ticks that stand for no score: between two reps, below zero reps, and in
	// the gap between capped results and finished times.
	for (const rank of [
		capped(12) + 0.5,
		capped(0) - 1,
		-750_000_000,
		-500_000_000,
		-250_000_000,
	]) {
		expect(format(rank)).toBe("");
	}
});

it.each(["load", "emom"] as const)("keeps raw %s tick values", (type) => {
	expect(wodRankTickFormatter(type)(100)).toBe("100");
});

it("shows the formatted score in the tooltip", () => {
	expect(wodTooltipValue({ payload: { rank: -363, score: "6:03" } })).toBe(
		"6:03",
	);
});

it("gives every For Time tick its own time for a one-second range", () => {
	const labels = yAxisLabels(
		renderHistory("forTime", [{ timeSeconds: 363 }, { timeSeconds: 362 }]),
	);
	expect(labels).toEqual(expect.arrayContaining(["6:03", "6:02"]));
	expect(new Set(labels).size).toBe(labels.length);
});

// The chart pads a flat history with ranks above zero, faster than any finish.
it.each([
	["0 s", [0, 0], ["0:00"]],
	["1 s", [1, 1], ["0:01", "0:00"]],
	["a single 1 s", [1], ["0:01", "0:00"]],
])("labels 0:00 once when every finish is %s", (_name, seconds, expected) => {
	const labels = yAxisLabels(
		renderHistory(
			"forTime",
			seconds.map((timeSeconds) => ({ timeSeconds })),
		),
	).filter(Boolean);
	expect(labels).toEqual(expect.arrayContaining(expected));
	expect(new Set(labels).size).toBe(labels.length);
});

it("shows the For Time hover value as a clock time", async () => {
	const container = renderHistory("forTime", [
		{ timeSeconds: 363 },
		{ timeSeconds: 362 },
	]);
	await vi.waitFor(() => expect(hoverLabel(container)).toBe("Result : 6:02"));
});

it.each([
	["load", { load: 100, loadUnit: "kg" }, "rank : 100"],
	["emom", { reps: 42 }, "rank : 42"],
] as const)("keeps the raw %s hover value", async (type, score, label) => {
	const container = renderHistory(type, [score, score]);
	await vi.waitFor(() => expect(hoverLabel(container)).toBe(label));
});
