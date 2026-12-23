import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

const search: { view?: string; exercise?: string } = {};
let overview: unknown;

// Routes live in src/routes, where a test file would become a route, so the
// page is tested from here with the router reduced to what it uses.
vi.mock("@tanstack/react-router", () => ({
	createFileRoute: () => (options: unknown) => ({
		options,
		useSearch: () => search,
	}),
	Link: ({
		to,
		search: params,
		children,
		className,
	}: {
		to: string;
		search?: Record<string, string>;
		children: ReactNode;
		className?: string;
	}) => (
		<a
			href={`${to}${params ? `?${new URLSearchParams(params)}` : ""}`}
			className={className}
		>
			{children}
		</a>
	),
}));
vi.mock("@convex/_generated/api", () => ({
	api: {
		progress: { overview: "overview", weeklyVolume: "weeklyVolume" },
		oneRepMaxes: {
			listCurrentForUser: "listCurrentForUser",
			listForExercise: "listForExercise",
		},
		bodyMetrics: { list: "bodyMetricsList" },
	},
}));
vi.mock("convex/react", () => ({
	useQuery: (query: string) =>
		query === "overview"
			? overview
			: query === "listCurrentForUser"
				? [
						{
							exerciseId: "shipped:exercise:barbell-back-squat",
							value: 225,
							unit: "lbs",
							date: Date.parse("2026-11-18T12:00:00Z"),
						},
					]
				: [],
}));
vi.mock("#/lib/exercises", () => ({
	useExercises: () => [
		{
			_id: "shipped:exercise:barbell-bench-press",
			name: "Barbell Bench Press",
		},
		{ _id: "shipped:exercise:barbell-back-squat", name: "Barbell Back Squat" },
	],
}));

import { LocaleProvider } from "#/lib/i18n";
import { Route } from "#/routes/_app/_authed/progress/index";

const Page = (
	Route as unknown as { options: { component: () => ReactElement } }
).options.component;

const at = (date: string) => Date.parse(`${date}T12:00:00Z`);

function renderPage(locale: "en" | "nl" = "en") {
	render(
		<LocaleProvider initialLocale={locale}>
			<Page />
		</LocaleProvider>,
	);
}

beforeEach(() => {
	delete search.view;
	delete search.exercise;
});

it("shows one empty state with a start link for an empty account (APP-1222)", () => {
	overview = {
		hasStrength: false,
		hasEndurance: false,
		muscleGroups: [],
		topLifts: [],
		records: [],
		bodyWeight: { latest: null, points: [] },
	};
	renderPage();
	expect(screen.getByText("No progress yet")).toBeTruthy();
	expect(
		screen.getByRole("link", { name: "Start training" }).getAttribute("href"),
	).toBe("/train");
	expect(screen.queryByText("Recent records")).toBeNull();
	expect(screen.queryByText("No weigh-in yet")).toBeNull();
});

it("opens on strength cards and weight, with Body but no Running (APP-1222)", () => {
	overview = {
		hasStrength: true,
		hasEndurance: true,
		muscleGroups: [{ group: "chest", sets: 12, average: 10.5 }],
		topLifts: [
			{
				exerciseId: "shipped:exercise:barbell-bench-press",
				sets: 9,
				points: [
					{ date: at("2026-11-04"), valueKg: 100 },
					{ date: at("2026-11-18"), valueKg: 102.5 },
				],
			},
		],
		records: [
			{
				exerciseId: "shipped:exercise:barbell-back-squat",
				kind: "measured",
				valueKg: 140,
				weight: 140,
				reps: 1,
				unit: "kg",
				date: at("2026-11-18"),
			},
		],
		bodyWeight: {
			latest: { date: at("2026-11-18"), weight: 81.1, unit: "kg" },
			points: [
				{ date: at("2026-11-01"), weight: 82.4, unit: "kg" },
				{ date: at("2026-11-18"), weight: 81.1, unit: "kg" },
			],
		},
	};
	renderPage("nl");
	expect(screen.getByText("Werksets per spiergroep · deze week")).toBeTruthy();
	expect(
		screen.getByLabelText("Borst: 12 werksets deze week, gemiddeld 10,5"),
	).toBeTruthy();
	expect(screen.getByText("▲ 2,5 kg")).toBeTruthy();
	expect(screen.getByText("▼ 1,3 kg in 6 weken")).toBeTruthy();
	expect(screen.getByText("Lichaam")).toBeTruthy();
	expect(
		screen.getByRole("link", { name: "Alle oefeningen" }).getAttribute("href"),
	).toBe("/progress?view=exercises");
	expect(screen.queryByText("Hardlopen")).toBeNull();
	expect(
		screen
			.getByRole("link", { name: /Barbell Bench Press/ })
			.getAttribute("href"),
	).toBe("/progress?exercise=shipped%3Aexercise%3Abarbell-bench-press");
});

it("lists trained exercises and searches all of them (APP-1222)", () => {
	search.view = "exercises";
	renderPage();
	expect(screen.getByText("Trained")).toBeTruthy();
	expect(screen.getByText("Barbell Back Squat")).toBeTruthy();
	// Stored in pounds, shown in kilos.
	expect(screen.getByText(/^1RM 102\.1 kg/)).toBeTruthy();
	expect(screen.queryByText("Barbell Bench Press")).toBeNull();
	fireEvent.change(screen.getByLabelText("Search an exercise"), {
		target: { value: "bench" },
	});
	expect(screen.getByText("Barbell Bench Press")).toBeTruthy();
	expect(screen.queryByText("Barbell Back Squat")).toBeNull();
});
