import type { Doc } from "@convex/_generated/dataModel";
import { scoreRank } from "@foundry/core";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { cloneElement, type ReactElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { type Locale, LocaleProvider } from "#/lib/i18n";
import {
	WodResultHistory,
	wodPlotValues,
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
	timeCapSeconds?: number,
	locale: Locale = "en",
) {
	const results = scores.map((score, i) => ({
		_id: `result-${i}`,
		date: Date.UTC(2026, 0, i + 1, 12),
		rxScaled: "rx",
		...score,
	})) as Doc<"wodResults">[];
	return render(
		<LocaleProvider initialLocale={locale}>
			<WodResultHistory
				type={type}
				results={results}
				timeCapSeconds={timeCapSeconds}
			/>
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

// APP-1553: Load and EMOM hover values read "rank : 100", in kg for a lbs load.
it.each([
	["load", { load: 100, loadUnit: "kg" }, "en", "Result : 100 kg"],
	["load", { load: 100, loadUnit: "kg" }, "nl", "Resultaat : 100 kg"],
	["load", { load: 225, loadUnit: "lbs" }, "en", "Result : 225 lbs"],
	["emom", { reps: 42 }, "en", "Result : 42 reps"],
	["emom", { reps: 42 }, "nl", "Resultaat : 42 reps"],
] as const)(
	"shows the %s hover value %o in %s as the logged score",
	async (type, score, locale, label) => {
		const container = renderHistory(type, [score, score], undefined, locale);
		await vi.waitFor(() => expect(hoverLabel(container)).toBe(label));
	},
);

it("keeps decimal Load ticks", () => {
	const labels = yAxisLabels(
		renderHistory("load", [
			{ load: 1, loadUnit: "kg" },
			{ load: 1.5, loadUnit: "kg" },
		]),
	);
	expect(labels.some((label) => label?.includes("."))).toBe(true);
});

// APP-1360: AMRAP ranks are rounds × 100000 + reps and read as "500012".
it("labels AMRAP ticks in whole rounds", () => {
	const format = wodRankTickFormatter("amrap");
	const [value] = wodPlotValues("amrap", [{ rounds: 5, reps: 0 }]);
	expect(format(value)).toBe("5");

	const labels = yAxisLabels(
		renderHistory("amrap", [
			{ rounds: 4, reps: 20 },
			{ rounds: 5, reps: 12 },
		]),
	);
	expect(labels).toEqual(["0", "2", "4", "6", "8"]);
});

it("keeps more AMRAP reps above fewer within the same round", () => {
	const [fewer, more] = wodPlotValues("amrap", [
		{ rounds: 5, reps: 3 },
		{ rounds: 5, reps: 12 },
	]);
	expect(more).toBeGreaterThan(fewer);
});

it("shows the AMRAP hover value as rounds and reps", async () => {
	const container = renderHistory("amrap", [
		{ rounds: 4, reps: 20 },
		{ rounds: 5, reps: 12 },
	]);
	await vi.waitFor(() => expect(hoverLabel(container)).toBe("Result : 5 + 12"));
});

const capped = { timeCapped: true, reps: 12 };

it.each([
	["at the time cap", [{ timeSeconds: 480 }, capped], 600, [-480, -600]],
	[
		"just below the slowest finish without a cap",
		[{ timeSeconds: 400 }, capped, { timeSeconds: 500 }],
		undefined,
		[-400, -510, -500],
	],
	[
		"one second below a single finish without a cap",
		[{ timeSeconds: 400 }, capped],
		undefined,
		[-400, -401],
	],
	["at the time cap without any finish", [capped], 600, [-600]],
	[
		"at its capped rank with neither a cap nor a finish",
		[capped],
		undefined,
		[scoreRank("forTime", capped)],
	],
])("plots a capped For Time result %s", (_name, results, cap, expected) => {
	expect(wodPlotValues("forTime", results, cap)).toEqual(expected);
});

it.each([600, undefined])(
	"keeps finished times readable next to a capped result (cap %s)",
	async (cap) => {
		const container = renderHistory(
			"forTime",
			[{ timeSeconds: 540 }, { timeSeconds: 480 }, capped],
			cap,
		);
		const labels = yAxisLabels(container);
		expect(labels.length).toBeGreaterThan(2);
		expect(new Set(labels).size).toBe(labels.length);
		// Every tick is a time between 7:00 and 10:59.
		for (const label of labels) expect(label).toMatch(/^(7|8|9|10):\d\d$/);
		await vi.waitFor(() =>
			expect(hoverLabel(container)).toBe("Result : CAP+12"),
		);
	},
);

it("shows each result's own hover value when results share a date", async () => {
	const date = Date.UTC(2026, 0, 5, 12);
	const container = renderHistory(
		"forTime",
		[
			{ timeSeconds: 300, date },
			{ ...capped, date },
		],
		600,
	);
	await vi.waitFor(() => expect(hoverLabel(container)).toBe("Result : CAP+12"));
	expect(container.querySelector(".recharts-tooltip-label")?.textContent).toBe(
		"Jan 5",
	);
	expect(
		[
			...container.querySelectorAll(
				".recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value",
			),
		].map((tick) => tick.textContent),
	).toEqual(["Jan 5", "Jan 5"]);
});

// APP-1552: the badge was English in Dutch and could read "+99996 reps".
it.each([
	["en", ["PR +1 round", "PR +1 round 4 reps", "PR"]],
	["nl", ["PR +1 ronde", "PR +1 ronde 4 herh.", "PR"]],
] as const)(
	"shows AMRAP improvements in the %s PR badges",
	(locale, badges) => {
		const container = renderHistory(
			"amrap",
			[
				{ rounds: 4, reps: 8 },
				{ rounds: 5, reps: 12 },
				{ rounds: 6, reps: 4 },
			],
			undefined,
			locale,
		);
		// Newest result first; the oldest is a first result, without an improvement.
		expect(
			[...container.querySelectorAll("span")]
				.map((span) => span.textContent)
				.filter((text) => text?.startsWith("PR")),
		).toEqual(badges);
	},
);
