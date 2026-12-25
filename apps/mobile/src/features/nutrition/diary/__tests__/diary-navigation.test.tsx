import { shiftIsoDate as diaryShift } from "@foundry/core";
import {
	formatLongDate as diaryDateLabel,
	todayIsoDate as diaryToday,
} from "../../../../dates/calendar-day";
/**
 * Nutrition's sub-screens are pushed routes, not conditional renders.
 *
 * The difference is invisible in a screenshot and load-bearing on a phone.
 * A pushed route is what gives iOS the edge-swipe back gesture and Android a
 * hardware back that closes the screen instead of leaving the app — neither of
 * which a `useState` swap inside the tab can offer, because there is nothing
 * on the stack to go back to.
 *
 * So what these assert is the thing the platform gestures are built on: the
 * router's own state. Each sub-screen has its own address, arrives with the
 * day and slot the user was looking at, and can be gone back from onto the
 * diary. `await testRouter.back()` is the same navigation the edge swipe and the
 * hardware button perform.
 */

import {
	mealSlotAt,
	shiftIsoDate,
	totalNutrients,
	weekStartMonday,
} from "@foundry/core";
import { useMutation, useQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import {
	fireEvent,
	screen,
	testRouter,
	waitFor,
} from "expo-router/testing-library";
import { todayIsoDate } from "../../../../dates/calendar-day";
import { pressPending } from "../../../../test-support/press-pending";
import { renderApp } from "../../../../test-support/render-app";
import { weekDates } from "../../week/weekly-review";

const value = (amount: number) => ({ kind: "value" as const, amount });

const loggedEntry = {
	_id: "entry-1",
	meal: "lunch" as const,
	name: { en: "Apple", nl: "Appel" },
	serving: { en: "Piece × 1", nl: "Stuk × 1" },
	quantity: 1,
	amount: 135,
	baseUnit: "g" as const,
	provenance: { source: "oneOff" as const },
	nutrients: {
		energy: value(76),
		protein: value(0.3),
		carbs: value(15),
		fat: value(0.2),
		saturatedFat: value(0.1),
		fibre: value(2.7),
		sugars: value(13.5),
		salt: value(0.01),
	},
};

beforeEach(() => {
	jest.clearAllMocks();
	jest.mocked(useQuery).mockImplementation((reference, args?) => {
		if (getFunctionName(reference) === "nutritionGoals:forDate")
			return { goals: [], basis: "reference", effectiveFrom: null };
		if (getFunctionName(reference) === "nutritionReview:week") {
			const startDate = (args as { startDate: string }).startDate;
			return {
				startDate,
				endDate: shiftIsoDate(startDate, 6),
				days: weekDates(startDate).map((date) => ({
					date,
					entryCount: 0,
					totals: totalNutrients([]),
					goals: [],
					goalBasis: "reference",
					effectiveFrom: null,
				})),
				averages: {
					energyDays: 0,
					proteinDays: 0,
					energyQualified: false,
					proteinQualified: false,
				},
			};
		}
		// The weekly check-in has its own tests; here it stays loading.
		if (getFunctionName(reference) === "energyBalance:checkIn")
			return undefined;
		return { entries: [loggedEntry], totals: {} };
	});
	jest
		.mocked(useMutation)
		.mockReturnValue(
			jest.fn().mockResolvedValue(undefined) as unknown as ReturnType<
				typeof useMutation
			>,
		);
});

/** A library combo opens its editor; logging starts from its ⋯ menu. */
async function openComboLog() {
	await fireEvent.press(await screen.findByLabelText("More"));
	await fireEvent.press(await screen.findByText("Log…"));
}

describe("Nutrition navigation", () => {
	it("returns a logged One-off Entry to its diary day", async () => {
		let acknowledge!: () => void;
		const pending = new Promise<void>((resolve) => {
			acknowledge = resolve;
		});
		jest.mocked(useMutation).mockReturnValue(jest.fn(() => pending) as never);
		const date = "2026-09-24";
		const app = await renderApp(`/nutrition-one-off?date=${date}&meal=dinner`);
		await fireEvent.changeText(
			await screen.findByLabelText("Name"),
			"One-off soup",
		);
		await fireEvent.changeText(screen.getByLabelText("Amount"), "1");
		await fireEvent.changeText(screen.getByLabelText("Energy"), "120");
		// The photo popup's Icon › submenu.
		await fireEvent.press(screen.getByLabelText("Food visual"));
		await fireEvent.press(await screen.findByText("Icon"));
		await fireEvent.press(await screen.findByText("Fruit"));
		await pressPending(screen.getByLabelText("Log"));
		expect(app.getPathname()).toBe("/nutrition-one-off");
		expect(screen.getByDisplayValue("One-off soup")).toBeTruthy();
		acknowledge();
		await waitFor(() => expect(app.getPathname()).toBe("/nutrition"));
		expect(await screen.findByText("One-off soup")).toBeTruthy();
		expect(screen.getByLabelText("One-off soup visual")).toBeTruthy();
	});

	it("explains invalid One-off Entry amounts and keeps the entered values", async () => {
		await renderApp("/nutrition-one-off");
		await fireEvent.changeText(
			await screen.findByLabelText("Name"),
			"One-off soup",
		);
		await fireEvent.changeText(screen.getByLabelText("Amount"), "0");
		await fireEvent.press(screen.getByLabelText("Log"));
		expect(
			await screen.findByText("Enter an amount greater than zero."),
		).toBeTruthy();
		expect(screen.getByDisplayValue("One-off soup")).toBeTruthy();
		expect(screen.getByDisplayValue("0")).toBeTruthy();
	});

	it("opens Week overview first from the menu and returns to the selected day", async () => {
		const app = await renderApp();
		const selectedDate = shiftIsoDate(todayIsoDate(), -1);
		await fireEvent.press(
			await screen.findByLabelText(
				diaryDateLabel(diaryShift(diaryToday(), -1), "en"),
			),
		);
		expect(screen.queryByLabelText("Week overview")).toBeNull();

		await fireEvent.press(await screen.findByLabelText("More nutrition tools"));
		const menuActions = screen.getAllByRole("button");
		const weekAction = await screen.findByText("Week overview");
		expect(
			menuActions.indexOf(screen.getByLabelText("Week overview")),
		).toBeLessThan(menuActions.indexOf(screen.getByLabelText("Food library")));
		await fireEvent.press(weekAction);

		await waitFor(() =>
			expect(app.getPathname()).toBe("/nutrition-weekly-review"),
		);
		expect(app.getSearchParams()).toMatchObject({ startDate: selectedDate });
		const monday = weekStartMonday(selectedDate);
		if (monday === weekStartMonday(todayIsoDate())) {
			// An empty current week offers logging today instead (APP-1284).
			await fireEvent.press(await screen.findByText("Log today"));
			await waitFor(() => expect(app.getPathname()).toBe("/nutrition-food"));
			expect(app.getSearchParams()).toMatchObject({ date: todayIsoDate() });
			return;
		}
		await fireEvent.press(await screen.findByText("Open Monday in diary"));

		await waitFor(() => expect(app.getPathname()).toBe("/nutrition"));
		expect(
			await screen.findByLabelText(diaryDateLabel(monday, "en")),
		).toBeSelected();
	});

	it("opens assisted logging from the diary tools and returns to the diary", async () => {
		const app = await renderApp();
		await fireEvent.press(await screen.findByLabelText("More nutrition tools"));
		await fireEvent.press(await screen.findByText("Entry help"));
		await waitFor(() =>
			expect(app.getPathname()).toBe("/nutrition-assistance"),
		);
		expect(app.getSearchParams()).toMatchObject({
			date: todayIsoDate(),
			meal: mealSlotAt(new Date()),
		});
		expect(testRouter.canGoBack()).toBe(true);
		await testRouter.back();
		await waitFor(() => expect(app.getPathname()).toBe("/nutrition"));
	});
	it("pushes the food browser with the meal and day it was opened from", async () => {
		const app = await renderApp();
		await fireEvent.press(await screen.findByLabelText("Add food to Dinner"));

		await waitFor(() => expect(app.getPathname()).toBe("/nutrition-food"));
		expect(app.getSearchParams()).toMatchObject({
			meal: "dinner",
			date: todayIsoDate(),
		});
		// The title menu carries the route's meal as the destination.
		expect(
			(await screen.findAllByLabelText(/^Logging into Dinner, /)).length,
		).toBeGreaterThan(0);
	});
	it("preserves Dinner when switching from Add food to Log once", async () => {
		const app = await renderApp();
		await fireEvent.press(await screen.findByLabelText("Add food to Dinner"));
		await fireEvent.press(await screen.findByLabelText("More food actions"));
		await fireEvent.press(await screen.findByText("Log once"));
		await waitFor(() => expect(app.getPathname()).toBe("/nutrition-one-off"));
		expect(app.getSearchParams()).toMatchObject({
			date: todayIsoDate(),
			meal: "dinner",
		});
		// The destination is the title menu; all eight values are there at once.
		expect(
			(await screen.findAllByLabelText(/^Logging into Dinner, /)).length,
		).toBeGreaterThan(0);
		expect(screen.getByLabelText("Carbohydrates")).toBeTruthy();
		expect(screen.getByLabelText("Salt")).toBeTruthy();
		await fireEvent.press(screen.getByLabelText("Cancel"));
		await waitFor(() => expect(app.getPathname()).toBe("/nutrition-food"));
		expect(app.getSearchParams()).toMatchObject({ meal: "dinner" });
	});

	it("switches between One-off and reusable food authoring", async () => {
		const app = await renderApp();
		await fireEvent.press(await screen.findByLabelText("Add food to Dinner"));
		await fireEvent.press(await screen.findByLabelText("More food actions"));
		await fireEvent.press(await screen.findByText("Log once"));

		// What was typed goes along to the other kind of form, and back.
		await fireEvent.changeText(await screen.findByLabelText("Name"), "Soup");
		await fireEvent.press(
			await screen.findByRole("radio", { name: "Personal food" }),
		);
		await waitFor(() => expect(app.getPathname()).toBe("/nutrition-food"));
		expect(await screen.findByDisplayValue("Soup")).toBeTruthy();

		await fireEvent.press(screen.getByRole("radio", { name: "One-off" }));
		await waitFor(() => expect(app.getPathname()).toBe("/nutrition-one-off"));
		expect(await screen.findByDisplayValue("Soup")).toBeTruthy();
	});

	it("goes back from the food browser onto the diary it was pushed from", async () => {
		const app = await renderApp();
		await fireEvent.press(await screen.findByLabelText("Add food to Dinner"));
		await waitFor(() => expect(app.getPathname()).toBe("/nutrition-food"));

		// The same navigation iOS's edge swipe and Android's back button perform.
		expect(testRouter.canGoBack()).toBe(true);
		await testRouter.back();

		await waitFor(() => expect(app.getPathname()).toBe("/nutrition"));
		expect(await screen.findByText("Today")).toBeTruthy();
	});

	it("pushes the entry editor addressed by the entry it edits", async () => {
		const app = await renderApp();
		await fireEvent.press(await screen.findByLabelText("Edit entry: Apple"));

		await waitFor(() => expect(app.getPathname()).toBe("/nutrition-entry"));
		expect(app.getSearchParams()).toMatchObject({
			id: "entry-1",
			meal: "lunch",
		});
		expect(await screen.findByLabelText("Quantity")).toBeTruthy();

		await testRouter.back();
		await waitFor(() => expect(app.getPathname()).toBe("/nutrition"));
	});

	it("pushes the Food library from the nutrition menu", async () => {
		const app = await renderApp();
		await fireEvent.press(await screen.findByLabelText("More nutrition tools"));
		await fireEvent.press(await screen.findByText("Food library"));

		await waitFor(() => expect(app.getPathname()).toBe("/nutrition-library"));
		expect(await screen.findByText("Your own foods live here")).toBeTruthy();

		await testRouter.back();
		await waitFor(() => expect(app.getPathname()).toBe("/nutrition"));
	});

	it("carries the chosen entries to the Combo builder by id", async () => {
		const app = await renderApp();
		await fireEvent.press(await screen.findByLabelText("More nutrition tools"));
		await fireEvent.press(await screen.findByText("Select"));
		await fireEvent.press(await screen.findByLabelText("Select Apple"));
		await fireEvent.press(await screen.getByLabelText("Make combo"));

		await waitFor(() => expect(app.getPathname()).toBe("/nutrition-combo-new"));
		expect(app.getSearchParams()).toMatchObject({ entryIds: "entry-1" });
	});

	it("ends selection before browsing another day", async () => {
		const app = await renderApp();
		await fireEvent.press(await screen.findByLabelText("More nutrition tools"));
		await fireEvent.press(await screen.findByText("Select"));
		await fireEvent.press(await screen.findByLabelText("Select Apple"));
		expect(screen.getByLabelText("Make combo")).toBeTruthy();
		expect(screen.queryByText("All goals")).toBeNull();
		expect(
			screen.queryByLabelText(
				diaryDateLabel(diaryShift(diaryToday(), -1), "en"),
			),
		).toBeNull();
		await fireEvent.press(screen.getByText("Cancel"));

		await fireEvent.press(
			screen.getAllByLabelText(
				diaryDateLabel(diaryShift(diaryToday(), -1), "en"),
			)[0],
		);

		// The selection was of entries on the day just left, so it is over: no
		// count that outlives the entries behind it, and no enabled Continue
		// that would resolve to nothing.
		await waitFor(() =>
			expect(screen.queryByLabelText("Make combo")).toBeNull(),
		);
		expect(await screen.findByLabelText("More nutrition tools")).toBeTruthy();
		expect(app.getPathname()).toBe("/nutrition");
	});

	it("leaves the diary itself at the root, with nothing behind it", async () => {
		await renderApp();
		await screen.findByText("Today");
		// The tab is the bottom of the stack: back from here must not unwind
		// out of Nutrition into some other screen.
		expect(testRouter.canGoBack()).toBe(false);
	});

	it("pushes a Combo's options so back returns to the library before the diary", async () => {
		const app = await renderApp();
		const combo = app.repository.createCombo({
			name: "Breakfast",
			parts: [
				{
					reference: { kind: "oneOff" },
					snapshot: {
						name: { en: "Oats", nl: "Haver" },
						serving: { en: "Bowl", nl: "Kom" },
						quantity: 1,
						amount: 100,
						baseUnit: "g",
						provenance: { source: "oneOff" },
						nutrients: loggedEntry.nutrients,
					},
				},
			],
		});
		await fireEvent.press(await screen.findByLabelText("More nutrition tools"));
		await fireEvent.press(await screen.findByText("Food library"));
		await fireEvent.press((await screen.findAllByText("Combos"))[0]);
		await fireEvent.press(await screen.findByText("Breakfast"));
		await openComboLog();
		await waitFor(() =>
			expect(app.getSearchParams()).toMatchObject({
				comboId: combo.id,
				date: todayIsoDate(),
			}),
		);
		await testRouter.back();
		await waitFor(() =>
			expect(app.getPathname()).toBe(`/nutrition-combo/${combo.id}`),
		);
		await testRouter.back();
		await waitFor(() => expect(app.getPathname()).toBe("/nutrition-library"));
		await testRouter.back();
		await waitFor(() => expect(app.getPathname()).toBe("/nutrition"));
	});
});
