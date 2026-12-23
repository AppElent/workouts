import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

const search: { view?: string; exercise?: string; from?: string; q?: string } =
	{};
let overview: unknown;
const navigate = vi.fn();

// Routes live in src/routes, where a test file would become a route, so the
// page is tested from here with the router reduced to what it uses.
vi.mock("@tanstack/react-router", () => ({
	createFileRoute: () => (options: unknown) => ({
		options,
		useSearch: () => search,
	}),
	useNavigate: () => navigate,
	Link: ({
		to,
		search: params,
		children,
		className,
	}: {
		to: string;
		search?: Record<string, string | undefined>;
		children: ReactNode;
		className?: string;
	}) => (
		<a href={hrefFor(to, params)} className={className}>
			{children}
		</a>
	),
}));
function hrefFor(to: string, params?: Record<string, string | undefined>) {
	const query = new URLSearchParams(
		Object.entries(params ?? {}).filter(
			(entry): entry is [string, string] => entry[1] !== undefined,
		),
	).toString();
	return query ? `${to}?${query}` : to;
}

vi.mock("@convex/_generated/api", () => ({
	api: {
		progress: { overview: "overview", weeklyVolume: "weeklyVolume" },
		oneRepMaxes: {
			listCurrentForUser: "listCurrentForUser",
			listForExercise: "listForExercise",
		},
		bodyMetrics: { list: "bodyMetricsList" },
		exercises: { getHistory: "getHistory" },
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
	delete search.from;
	delete search.q;
	navigate.mockClear();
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
	expect(screen.getByText("▼ 1,3 kg in 2 weken")).toBeTruthy();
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
	// Kept in the URL in place, so the browser's Back restores it (APP-2068).
	expect(navigate).toHaveBeenLastCalledWith({
		to: "/progress",
		search: { view: "exercises", q: "bench" },
		replace: true,
	});
});

it("opens an exercise from the list and leads back to the list with its search (APP-2050)", () => {
	search.view = "exercises";
	search.q = "bench";
	renderPage();
	expect(
		(screen.getByLabelText("Search an exercise") as HTMLInputElement).value,
	).toBe("bench");
	expect(
		screen
			.getByRole("link", { name: /Barbell Bench Press/ })
			.getAttribute("href"),
	).toBe(
		"/progress?exercise=shipped%3Aexercise%3Abarbell-bench-press&from=exercises&q=bench",
	);
});

it("shows All exercises as the way back from an exercise opened from the list (APP-2050)", () => {
	search.exercise = "shipped:exercise:barbell-bench-press";
	search.from = "exercises";
	search.q = "bench";
	renderPage();
	expect(
		screen.getByRole("link", { name: "All exercises" }).getAttribute("href"),
	).toBe("/progress?view=exercises&q=bench");
	expect(screen.queryByRole("link", { name: "Progress" })).toBeNull();
});

it("keeps Progress as the way back from an exercise opened on the overview (APP-2050)", () => {
	search.exercise = "shipped:exercise:barbell-bench-press";
	renderPage();
	expect(
		screen.getByRole("link", { name: "Progress" }).getAttribute("href"),
	).toBe("/progress");
});

it("describes the span the weigh-ins really cover (APP-2068)", () => {
	const weighIns = (first: number, last: number) => ({
		hasStrength: false,
		hasEndurance: true,
		muscleGroups: [],
		topLifts: [],
		records: [],
		bodyWeight: {
			latest: { date: at("2026-12-04"), weight: last, unit: "kg" },
			points: [
				{ date: at("2026-12-01"), weight: first, unit: "kg" },
				{ date: at("2026-12-04"), weight: last, unit: "kg" },
			],
		},
	});
	overview = weighIns(82.4, 81.9);
	renderPage();
	expect(screen.getByText("▼ 0.5 kg in 3 days")).toBeTruthy();
	cleanup();
	overview = weighIns(82.4, 82.4);
	renderPage("nl");
	expect(screen.getByText("= gelijk aan 3 dagen geleden")).toBeTruthy();
	cleanup();
	overview = {
		...weighIns(82.4, 82.1),
		bodyWeight: {
			latest: { date: at("2026-12-04"), weight: 82.1, unit: "kg" },
			points: [
				{ date: at("2026-12-04") - 3_600_000, weight: 82.4, unit: "kg" },
				{ date: at("2026-12-04"), weight: 82.1, unit: "kg" },
			],
		},
	};
	renderPage();
	expect(screen.getByText("▼ 0.3 kg within a day")).toBeTruthy();
	expect(screen.queryByText("Weight · 6 weeks")).toBeNull();
});
