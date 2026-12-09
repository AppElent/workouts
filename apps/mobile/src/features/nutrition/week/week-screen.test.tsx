import { NUTRIENT_KEYS, shiftIsoDate, weekStartMonday } from "@foundry/core";
import { useConvexConnectionState, useQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import { act, fireEvent, screen } from "expo-router/testing-library";
import * as ReactNative from "react-native";
import { OFFLINE_GRACE_MS } from "../../../convex/stalled-offline";
import { todayIsoDate } from "../../../dates/calendar-day";
import { PREFERENCE_KEYS, writeLocal } from "../../../local-store/local-store";
import { renderApp } from "../../../test-support/render-app";
import { leadingInset } from "../../../test-support/surface-inset";
import { metrics } from "../../../theme";
import { emptyReviewTotals, weekDates } from "./weekly-review";

const mockUseQuery = jest.mocked(useQuery);
const mockConnection = jest.mocked(useConvexConnectionState);

const thisWeek = weekStartMonday(todayIsoDate());
const lastWeek = shiftIsoDate(thisWeek, -7);
const goals = [
	{ nutrient: "fat", direction: "max", target: 80 },
	{ nutrient: "protein", direction: "min", target: 120 },
] as const;

function reviewDay(
	date: string,
	amounts: { energy: number; fat: number; protein: number } | null,
	withGoals = true,
) {
	const totals = emptyReviewTotals();
	if (amounts)
		for (const key of NUTRIENT_KEYS)
			totals[key] = {
				...totals[key],
				amount: (amounts as Record<string, number>)[key] ?? 0,
				entryCount: 3,
				valueCount: 3,
			};
	return {
		date,
		entryCount: amounts ? 3 : 0,
		totals,
		goals: withGoals ? [...goals] : [],
		goalBasis: withGoals ? ("effective" as const) : ("reference" as const),
		effectiveFrom: withGoals ? "2026-01-01" : null,
	};
}

function serveWeek(
	days: ReturnType<typeof reviewDay>[] | undefined,
	/** Other weeks by start date, such as the week before an empty one. */
	others: Record<string, ReturnType<typeof reviewDay>[]> = {},
) {
	mockUseQuery.mockImplementation((reference, args?) => {
		const name = getFunctionName(reference);
		const startDate = (args as { startDate?: string } | undefined)?.startDate;
		if (name === "nutritionReview:week" && startDate && others[startDate])
			return { startDate, days: others[startDate], averages: {} };
		if (name === "nutritionReview:week")
			return days && { startDate: lastWeek, days, averages: {} };
		if (name === "nutritionDiary:loggedDates") return [];
		return undefined;
	});
}

const dates = weekDates(lastWeek);
const fullWeek = (withGoals = true) => [
	reviewDay(dates[0], { energy: 2100, fat: 70, protein: 130 }, withGoals),
	reviewDay(dates[1], { energy: 2500, fat: 95, protein: 100 }, withGoals),
	reviewDay(dates[2], { energy: 2300, fat: 90, protein: 125 }, withGoals),
	reviewDay(dates[3], null, withGoals),
	reviewDay(dates[4], null, withGoals),
	reviewDay(dates[5], null, withGoals),
	reviewDay(dates[6], null, withGoals),
];

describe("week overview", () => {
	beforeEach(() => {
		writeLocal(PREFERENCE_KEYS.locale, "en");
		mockConnection.mockReturnValue({
			isWebSocketConnected: true,
		} as ReturnType<typeof useConvexConnectionState>);
	});

	afterEach(() => jest.useRealTimers());

	it("summarises the week against each day's goal", async () => {
		serveWeek(fullWeek());
		await renderApp(`/nutrition-weekly-review?startDate=${lastWeek}`);

		expect(await screen.findByText("Fat 2× too much")).toBeTruthy();
		expect(screen.getByText("avg. 2,300")).toBeTruthy();
		expect(
			screen.getByLabelText(/^Fat, avg\. 85 g\. .*over goal/),
		).toBeTruthy();
	});

	it("opens the goals of the week with day counts", async () => {
		serveWeek(fullWeek());
		await renderApp(`/nutrition-weekly-review?startDate=${lastWeek}`);

		await fireEvent.press(await screen.findByText("All goals"));

		expect(await screen.findByText("Goals this week")).toBeTruthy();
		expect(screen.getByText("2 of 3 days too much")).toBeTruthy();
		expect(screen.getByText("2 of 3 days above minimum")).toBeTruthy();
	});

	it("shows totals and a way to set goals when none applied", async () => {
		serveWeek(fullWeek(false));
		await renderApp(`/nutrition-weekly-review?startDate=${lastWeek}`);

		expect(await screen.findByText("Set goals")).toBeTruthy();
		expect(screen.queryByText("All goals")).toBeNull();
	});

	it("offers the diary from an empty earlier week, with the week before it", async () => {
		const before = shiftIsoDate(lastWeek, -7);
		serveWeek(
			dates.map((date) => reviewDay(date, null)),
			{ [before]: weekDates(before).map((date) => reviewDay(date, null)) },
		);
		await renderApp(`/nutrition-weekly-review?startDate=${lastWeek}`);

		expect(await screen.findByText("Nothing logged this week")).toBeTruthy();
		expect(
			screen.getByText("The week before · 0 of 7 days logged"),
		).toBeTruthy();
		expect(screen.getByText("Nothing logged then either.")).toBeTruthy();
		expect(screen.getByText("Open Monday in diary")).toBeTruthy();
		expect(screen.queryByText("Log today")).toBeNull();
	});

	it("turns an empty current week into last week's averages and Log today", async () => {
		serveWeek(
			weekDates(thisWeek).map((date) => reviewDay(date, null)),
			{ [lastWeek]: fullWeek() },
		);
		const app = await renderApp(
			`/nutrition-weekly-review?startDate=${thisWeek}`,
		);

		expect(
			await screen.findByText("Nothing logged this week yet"),
		).toBeTruthy();
		expect(screen.getByText("Last week · 3 of 7 days logged")).toBeTruthy();
		expect(
			screen.getByLabelText(
				"average per logged day: Energy 2,300 kcal, Protein 118.3 g, Carbohydrates 0 g, Fat 85 g",
			),
		).toBeTruthy();
		// No zero tiles for the empty week itself.
		expect(screen.queryByText("avg. 0")).toBeNull();

		await fireEvent.press(screen.getByText("Log today"));
		expect(app.getPathname()).toBe("/nutrition-food");
		expect(app.getSearchParams()).toMatchObject({ date: todayIsoDate() });
	});

	it("says Log vandaag in Dutch", async () => {
		writeLocal(PREFERENCE_KEYS.locale, "nl");
		serveWeek(
			weekDates(thisWeek).map((date) => reviewDay(date, null)),
			{ [lastWeek]: fullWeek() },
		);
		await renderApp(`/nutrition-weekly-review?startDate=${thisWeek}`);

		expect(await screen.findByText("Nog niets gelogd deze week")).toBeTruthy();
		expect(screen.getByText("Vorige week · 3 van 7 dagen gelogd")).toBeTruthy();
		expect(screen.getByText("Log vandaag")).toBeTruthy();
	});

	it.each([
		{ locale: "en", text: "avg. ~ 2,300" },
		{ locale: "nl", text: "gem. ~ 2.300" },
	])(
		"marks an average with an estimate in $locale",
		async ({ locale, text }) => {
			writeLocal(PREFERENCE_KEYS.locale, locale);
			const week = fullWeek();
			week[1] = {
				...week[1],
				totals: {
					...week[1].totals,
					energy: { ...week[1].totals.energy, qualified: true },
				},
			};
			serveWeek(week);
			await renderApp(`/nutrition-weekly-review?startDate=${lastWeek}`);

			expect(await screen.findByText(text)).toBeTruthy();
		},
	);

	it("leaves the average unmarked without estimates", async () => {
		serveWeek(fullWeek());
		await renderApp(`/nutrition-weekly-review?startDate=${lastWeek}`);

		expect(await screen.findByText("avg. 2,300")).toBeTruthy();
		expect(screen.queryByText(/~/)).toBeNull();
	});

	it("does not leave the week before as a skeleton offline", async () => {
		jest.useFakeTimers();
		mockConnection.mockReturnValue({
			isWebSocketConnected: false,
		} as ReturnType<typeof useConvexConnectionState>);
		// The empty week is cached; the week before it never arrives.
		mockUseQuery.mockImplementation((reference, args?) => {
			const name = getFunctionName(reference);
			const startDate = (args as { startDate?: string } | undefined)?.startDate;
			if (name === "nutritionReview:week" && startDate === lastWeek)
				return {
					startDate,
					days: dates.map((date) => reviewDay(date, null)),
					averages: {},
				};
			if (name === "nutritionDiary:loggedDates") return [];
			return undefined;
		});
		await renderApp(`/nutrition-weekly-review?startDate=${lastWeek}`);
		await act(async () => {
			jest.advanceTimersByTime(OFFLINE_GRACE_MS);
		});

		expect(
			await screen.findByText("The week before shows once you're online."),
		).toBeTruthy();
		expect(screen.getByText("Nothing logged this week")).toBeTruthy();
	});

	it("keeps the strip and explains when the week stalls offline", async () => {
		jest.useFakeTimers();
		mockConnection.mockReturnValue({
			isWebSocketConnected: false,
		} as ReturnType<typeof useConvexConnectionState>);
		serveWeek(undefined);
		await renderApp(`/nutrition-weekly-review?startDate=${lastWeek}`);
		await act(async () => {
			jest.advanceTimersByTime(OFFLINE_GRACE_MS);
		});

		expect(
			await screen.findByText("This Week overview is not on this phone yet"),
		).toBeTruthy();
		expect(screen.queryByText("Try again")).toBeNull();
		expect(screen.getAllByText("WK").length).toBe(5);
	});
});

describe("week overview at 320 pt and accessibility text (APP-1228)", () => {
	const originalWindow = ReactNative.Dimensions.get("window");
	beforeEach(() => {
		// `useWindowDimensions` reads Dimensions, so set it as well as the spy.
		ReactNative.Dimensions.set({
			window: { width: 320, height: 640, scale: 3, fontScale: 2 },
		});
		mockConnection.mockReturnValue({
			isWebSocketConnected: true,
		} as ReturnType<typeof useConvexConnectionState>);
		jest
			.spyOn(ReactNative, "useWindowDimensions")
			.mockReturnValue({ width: 320, height: 640, scale: 3, fontScale: 2 });
	});
	afterEach(() => {
		jest.restoreAllMocks();
		ReactNative.Dimensions.set({ window: originalWindow });
	});

	it("keeps the empty week's text off the card's edges", async () => {
		serveWeek(dates.map((date) => reviewDay(date, null)));
		await renderApp(`/nutrition-weekly-review?startDate=${lastWeek}`);

		for (const text of [
			"Nothing logged this week",
			"There is no average or goal status.",
			"Open Monday in diary",
		])
			expect(
				leadingInset(await screen.findByText(text)),
			).toBeGreaterThanOrEqual(metrics.cardInset);
	});

	it("keeps the empty current week whole: averages, logged days and Log today", async () => {
		serveWeek(
			weekDates(thisWeek).map((date) => reviewDay(date, null)),
			{ [lastWeek]: fullWeek() },
		);
		await renderApp(`/nutrition-weekly-review?startDate=${thisWeek}`);

		for (const text of [
			"Nothing logged this week yet",
			"Log a meal and your averages and goal status appear here.",
			"Last week · 3 of 7 days logged",
			"average per logged day",
			"Log today",
		])
			expect(
				leadingInset(await screen.findByText(text)),
			).toBeGreaterThanOrEqual(metrics.cardInset);
	});
});
