/**
 * The day, driven the way somebody holding the phone would drive it.
 *
 * Every assertion here is on something a user can see or a screen reader can
 * say. Nothing asserts which component rendered, which hook ran, or what a
 * data module returned: a test that noticed would have to be rewritten for no
 * reason.
 */

import { shiftIsoDate as diaryShift, shiftIsoDate } from "@foundry/core";
import { useMutation, useQuery, useQuery_experimental } from "convex/react";
import { getFunctionName } from "convex/server";
import {
	fireEvent,
	screen,
	waitFor,
	within,
} from "expo-router/testing-library";
import * as ReactNative from "react-native";
import {
	formatLongDate as diaryDateLabel,
	todayIsoDate as diaryToday,
	formatShortDate,
	todayIsoDate,
} from "../../../dates/calendar-day";
import { renderApp } from "../../../test-support/render-app";

const mockUseQuery = jest.mocked(useQuery);
const mockUseMutation = jest.mocked(useMutation);
const mockUseTrainingMarkerQuery = jest.mocked(useQuery_experimental);

describe("the nutrition day", () => {
	it("opens the calendar from the date and can browse another month", async () => {
		await renderApp();
		await screen.findByText("Today");
		await fireEvent.press(screen.getByLabelText("Choose date"));
		await fireEvent.press(await screen.findByLabelText("Next month"));
		const today = new Date();
		const next = new Date(today.getFullYear(), today.getMonth() + 1, 1, 12);
		expect(
			await screen.findByText(
				next.toLocaleDateString("en", { month: "long", year: "numeric" }),
			),
		).toBeTruthy();
	});
	it("opens on today, with the four meal slots in order", async () => {
		await renderApp();

		expect(await screen.findByText("Today")).toBeTruthy();
		for (const meal of ["Breakfast", "Lunch", "Dinner", "Snacks"]) {
			expect(screen.getByText(meal)).toBeTruthy();
		}
	});

	it("puts the goals above the meal slots", async () => {
		await renderApp();

		expect(await screen.findByText("No calorie goal")).toBeTruthy();
		expect(screen.getByLabelText("Set a goal")).toBeTruthy();
	});

	it("reorders goals from a row menu and saves the global order", async () => {
		const saveOrder = jest.fn().mockResolvedValue(null);
		mockUseMutation.mockImplementation(
			(reference) =>
				(getFunctionName(reference) === "nutritionGoals:setDisplayOrder"
					? saveOrder
					: jest.fn().mockResolvedValue(undefined)) as never,
		);
		mockUseQuery.mockImplementation((reference, _args?) => {
			if (getFunctionName(reference) === "nutritionGoals:forDate")
				return {
					goals: [
						{ nutrient: "energy", direction: "max", target: 2000 },
						{ nutrient: "protein", direction: "min", target: 120 },
						{ nutrient: "carbs", direction: "max", target: 260 },
					],
					basis: "effective",
					effectiveFrom: "2026-01-01",
					displayOrder: [
						"energy",
						"protein",
						"carbs",
						"fat",
						"saturatedFat",
						"fibre",
						"sugars",
						"salt",
					],
				};
			return { entries: [], totals: {} };
		});
		await renderApp();
		await fireEvent.press(await screen.findByText("All goals"));

		await fireEvent(
			await screen.findByLabelText("Energy: 0 / ≤2,000 kcal. Nothing logged."),
			"longPress",
		);
		await fireEvent.press(await screen.findByText("Reorder goals"));
		await fireEvent(
			screen.getByLabelText("Move Energy"),
			"accessibilityAction",
			{
				nativeEvent: { actionName: "increment" },
			},
		);
		// A double tap on Done saves the order once.
		const done = screen.getByText("Done");
		await fireEvent.press(done);
		await fireEvent.press(done);

		expect(saveOrder).toHaveBeenCalledTimes(1);
		expect(saveOrder).toHaveBeenCalledWith({
			displayOrder: [
				"protein",
				"energy",
				"carbs",
				"fat",
				"saturatedFat",
				"fibre",
				"sugars",
				"salt",
			],
		});
		await waitFor(() => expect(screen.queryByText("Cancel")).toBeNull());
		const collapsedRows = screen.getAllByLabelText(/Nothing logged\.$/);
		expect(collapsedRows[0]?.props.accessibilityLabel).toMatch(/^Protein:/);
		expect(collapsedRows[1]?.props.accessibilityLabel).toMatch(/^Energy:/);
	});

	it("shows the macro overview and opens all goal details in a sheet", async () => {
		mockUseQuery.mockImplementation((reference, _args?) => {
			if (getFunctionName(reference) === "nutritionGoals:forDate")
				return {
					goals: [
						{ nutrient: "energy", direction: "max", target: 2000 },
						{ nutrient: "protein", direction: "min", target: 120 },
						{ nutrient: "carbs", direction: "max", target: 260 },
						{ nutrient: "fat", direction: "max", target: 70 },
					],
					basis: "effective",
					effectiveFrom: "2026-01-01",
					displayOrder: [
						"energy",
						"protein",
						"carbs",
						"fat",
						"saturatedFat",
						"fibre",
						"sugars",
						"salt",
					],
				};
			return { entries: [], totals: {} };
		});
		await renderApp();

		expect(await screen.findByText("Protein")).toBeTruthy();
		expect(screen.getByLabelText("Carbohydrates: 0 of 260 g")).toBeTruthy();
		expect(screen.getByText("Fat")).toBeTruthy();
		await fireEvent.press(screen.getByText("All goals"));
		expect(
			await screen.findByLabelText("Energy: 0 / ≤2,000 kcal. Nothing logged."),
		).toBeTruthy();
		expect(
			screen.getByLabelText("Fat: 0 / ≤70 g. Nothing logged."),
		).toBeTruthy();
		await fireEvent.press(screen.getByLabelText("Close"));
		expect(await screen.findByText("Today")).toBeTruthy();
	});

	it("combines minimum and maximum bounds into one range row", async () => {
		mockUseQuery.mockImplementation((reference, _args?) => {
			if (getFunctionName(reference) === "nutritionGoals:forDate")
				return {
					goals: [
						{ nutrient: "energy", direction: "min", target: 1800 },
						{ nutrient: "energy", direction: "max", target: 2100 },
						{ nutrient: "protein", direction: "min", target: 120 },
					],
					basis: "effective",
					effectiveFrom: "2026-01-01",
					displayOrder: [
						"energy",
						"protein",
						"carbs",
						"fat",
						"saturatedFat",
						"fibre",
						"sugars",
						"salt",
					],
				};
			return {
				entries: [],
				totals: {
					energy: {
						amount: 1950,
						entryCount: 1,
						valueCount: 1,
						traceCount: 0,
						absentCount: 0,
						incomplete: false,
						qualified: false,
					},
				},
			};
		});
		await renderApp();
		await fireEvent.press(await screen.findByText("All goals"));

		expect(
			await screen.findByLabelText(
				"Energy: 1,950 / 1,800–2,100 kcal. Within range.",
			),
		).toBeTruthy();
		expect(screen.getByText("Within range")).toBeTruthy();
		expect(screen.queryByText(/more$/)).toBeNull();
	});

	it("keeps full goal descriptions available at accessibility text sizes", async () => {
		const dimensions = jest
			.spyOn(ReactNative, "useWindowDimensions")
			.mockReturnValue({ width: 320, height: 800, scale: 3, fontScale: 2 });
		mockUseQuery.mockImplementation((reference, _args?) => {
			if (getFunctionName(reference) === "nutritionGoals:forDate")
				return {
					goals: [
						{ nutrient: "energy", direction: "min", target: 1800 },
						{ nutrient: "energy", direction: "max", target: 2100 },
						{ nutrient: "protein", direction: "min", target: 120 },
					],
					basis: "effective",
					effectiveFrom: "2026-01-01",
					displayOrder: [
						"energy",
						"protein",
						"carbs",
						"fat",
						"saturatedFat",
						"fibre",
						"sugars",
						"salt",
					],
				};
			return {
				entries: [],
				totals: {
					energy: {
						amount: 1950,
						entryCount: 1,
						valueCount: 1,
						traceCount: 0,
						absentCount: 0,
						incomplete: false,
						qualified: false,
					},
					protein: {
						amount: 80,
						entryCount: 1,
						valueCount: 1,
						traceCount: 0,
						absentCount: 0,
						incomplete: false,
						qualified: false,
					},
				},
			};
		});

		try {
			await renderApp();
			await fireEvent.press(await screen.findByText("All goals"));
			expect(
				await screen.findByLabelText(
					"Energy: 1,950 / 1,800–2,100 kcal. Within range.",
				),
			).toBeTruthy();
			expect(
				screen.getByLabelText("Protein: 80 / ≥120 g. 40 g to minimum."),
			).toBeTruthy();
		} finally {
			dimensions.mockRestore();
		}
	});

	it("keeps a failed reorder draft open and explains that it was not saved", async () => {
		mockUseMutation.mockImplementation(
			(reference) =>
				(getFunctionName(reference) === "nutritionGoals:setDisplayOrder"
					? jest.fn().mockRejectedValue(new Error("offline"))
					: jest.fn().mockResolvedValue(undefined)) as never,
		);
		mockUseQuery.mockImplementation((reference, _args?) => {
			if (getFunctionName(reference) === "nutritionGoals:forDate")
				return {
					goals: [
						{ nutrient: "energy", direction: "max", target: 2000 },
						{ nutrient: "protein", direction: "min", target: 120 },
					],
					basis: "effective",
					effectiveFrom: "2026-01-01",
					displayOrder: [
						"energy",
						"protein",
						"carbs",
						"fat",
						"saturatedFat",
						"fibre",
						"sugars",
						"salt",
					],
				};
			return { entries: [], totals: {} };
		});
		await renderApp();
		await fireEvent.press(await screen.findByText("All goals"));

		await fireEvent(
			await screen.findByLabelText("Energy: 0 / ≤2,000 kcal. Nothing logged."),
			"longPress",
		);
		await fireEvent.press(await screen.findByText("Reorder goals"));
		await fireEvent.press(screen.getByText("Done"));

		expect(
			await screen.findByText(
				"Your goal order could not be saved. Your changes are still here.",
			),
		).toBeTruthy();
		expect(screen.getByText("Cancel")).toBeTruthy();
	});

	it("edits the Nutrition Goals for the selected Diary date", async () => {
		const goal = {
			nutrient: "energy",
			direction: "max",
			target: 2000,
		} as const;
		const goals = [goal];
		const history = {
			goals,
			basis: "effective" as const,
			effectiveFrom: "2026-01-01",
			displayOrder: [
				"energy",
				"protein",
				"carbs",
				"fat",
				"saturatedFat",
				"fibre",
				"sugars",
				"salt",
			],
		};
		mockUseQuery.mockImplementation((reference, _args?) => {
			const name = getFunctionName(reference);
			if (name === "nutritionGoals:forDate") return history;
			return { entries: [], totals: {} };
		});
		await renderApp();
		await fireEvent.press(
			await screen.findByLabelText(
				diaryDateLabel(diaryShift(diaryToday(), -1), "en"),
			),
		);
		await fireEvent.press(await screen.findByText("All goals"));
		await fireEvent.press(screen.getByText("Edit"));

		expect(
			await screen.findByText(/Also applies to .* through today\./),
		).toBeTruthy();
	});

	it("opens a row's Edit action at that nutrient", async () => {
		const goals = [
			{ nutrient: "energy", direction: "max", target: 2000 },
			{ nutrient: "protein", direction: "min", target: 120 },
		] as const;
		const history = {
			goals: [...goals],
			basis: "effective" as const,
			effectiveFrom: "2026-01-01",
			displayOrder: [
				"energy",
				"protein",
				"carbs",
				"fat",
				"saturatedFat",
				"fibre",
				"sugars",
				"salt",
			],
		};
		mockUseQuery.mockImplementation((reference, _args?) => {
			const name = getFunctionName(reference);
			if (name === "nutritionGoals:forDate") return history;
			return { entries: [], totals: {} };
		});
		await renderApp();
		await fireEvent.press(await screen.findByText("All goals"));
		await fireEvent(
			await screen.findByLabelText("Protein: 0 / ≥120 g. Nothing logged."),
			"accessibilityAction",
			{ nativeEvent: { actionName: "edit" } },
		);

		expect(await screen.findByLabelText("Protein minimum")).toBeTruthy();
	});

	it("gives each meal slot's icon-only plus a spoken name", async () => {
		await renderApp();
		await screen.findByText("Breakfast");

		await fireEvent.press(screen.getByLabelText("Add food to Lunch"));

		expect(
			(await screen.findAllByLabelText(/^Logging into Lunch, /)).length,
		).toBeGreaterThan(0);
	});

	it("explains an empty meal slot rather than leaving it blank", async () => {
		await renderApp();

		expect(await screen.findAllByText("Nothing yet")).toHaveLength(4);
	});

	it("steps back a day and returns to today", async () => {
		await renderApp();
		await screen.findByText("Today");

		await fireEvent.press(
			screen.getByLabelText(diaryDateLabel(diaryShift(diaryToday(), -1), "en")),
		);
		expect(await screen.findByText("Yesterday")).toBeTruthy();

		await fireEvent.press(
			screen.getByLabelText(diaryDateLabel(diaryToday(), "en")),
		);
		expect(await screen.findByText("Today")).toBeTruthy();
	});

	it("steps forward a day", async () => {
		await renderApp();
		await screen.findByText("Today");

		await fireEvent.press(
			screen.getByLabelText(diaryDateLabel(diaryShift(diaryToday(), 1), "en")),
		);

		expect(await screen.findByText("Tomorrow")).toBeTruthy();
	});

	it("carries the selected date into Find Food", async () => {
		await renderApp();
		await screen.findByText("Today");
		await fireEvent.press(
			screen.getByLabelText(diaryDateLabel(diaryShift(diaryToday(), -1), "en")),
		);
		await fireEvent.press(screen.getByLabelText("Add food to Breakfast"));

		// The browser's own title, which is the date it will log into.
		expect(
			await screen.findAllByText(
				formatShortDate(shiftIsoDate(todayIsoDate(), -1), "en"),
			),
		).toBeTruthy();
	});

	it("keeps the non-targeted nutrients collapsed until asked for them", async () => {
		await renderApp();
		await screen.findByText(/All goals|All nutrients/);

		expect(screen.queryByText("Saturated fat")).toBeNull();

		await fireEvent.press(screen.getByText(/All goals|All nutrients/));

		expect(await screen.findByText("Saturated fat")).toBeTruthy();
		expect(screen.getByText("Fibre")).toBeTruthy();
		expect(screen.getByText("Sugars")).toBeTruthy();
		expect(screen.getByText("Salt")).toBeTruthy();
	});

	it("carries the NEVO and derived-salt disclosures on the day itself", async () => {
		await renderApp();
		await fireEvent.press(await screen.findByLabelText("More nutrition tools"));
		await fireEvent.press(await screen.findByText("Data sources"));

		expect(
			await screen.findByText("Nutrition figures include NEVO 2025/9.0 data."),
		).toBeTruthy();
		expect(
			screen.getByText("Salt is derived by Appelent from the source's sodium."),
		).toBeTruthy();
	});

	it("shows a logged snapshot immediately and qualifies incomplete totals", async () => {
		mockUseQuery.mockImplementation((reference, _args?) => {
			if (getFunctionName(reference) === "nutritionGoals:forDate") {
				return {
					goals: [{ nutrient: "energy", direction: "max", target: 2000 }],
					basis: "reference",
					effectiveFrom: null,
				};
			}
			return {
				entries: [
					{
						_id: "entry-1",
						meal: "lunch",
						estimated: true,
						name: { en: "Apple", nl: "Appel" },
						serving: { en: "Piece × 1", nl: "Stuk × 1" },
						nutrients: {
							energy: { kind: "value", amount: 76 },
							protein: { kind: "trace" },
							carbs: { kind: "value", amount: 15 },
							fat: { kind: "absent" },
							saturatedFat: { kind: "value", amount: 0.1 },
							fibre: { kind: "value", amount: 2.7 },
							sugars: { kind: "value", amount: 13.5 },
							salt: { kind: "value", amount: 0.01 },
						},
					},
				],
				totals: {
					energy: {
						amount: 76,
						entryCount: 1,
						valueCount: 1,
						traceCount: 0,
						absentCount: 0,
						incomplete: false,
						qualified: false,
					},
					protein: {
						amount: 0,
						entryCount: 1,
						valueCount: 0,
						traceCount: 1,
						absentCount: 0,
						incomplete: false,
						qualified: true,
					},
					fat: {
						amount: 0,
						entryCount: 1,
						valueCount: 0,
						traceCount: 0,
						absentCount: 1,
						incomplete: true,
						qualified: true,
					},
				},
			};
		});
		await renderApp();

		expect(await screen.findByText("Apple")).toBeTruthy();
		expect(screen.getByText("Piece × 1")).toBeTruthy();
		// The estimated total keeps what is left, marked "~" (APP-1341).
		expect(screen.getByText("~ 1,924 kcal left")).toBeTruthy();
		expect(screen.queryByText("Approximate")).toBeNull();
		await fireEvent.press(screen.getByText("All goals"));
		expect((await screen.findAllByText(/~ 0 g/)).length).toBeGreaterThan(0);
		expect(screen.getByText(/≥ 0 g/)).toBeTruthy();
	});

	it("shows the met label on the ring when an estimated total meets a minimum", async () => {
		mockUseQuery.mockImplementation((reference, _args?) => {
			if (getFunctionName(reference) === "nutritionGoals:forDate") {
				return {
					goals: [{ nutrient: "energy", direction: "min", target: 2000 }],
					basis: "reference",
					effectiveFrom: null,
				};
			}
			return {
				entries: [],
				totals: {
					energy: {
						amount: 2100,
						entryCount: 1,
						valueCount: 1,
						traceCount: 0,
						absentCount: 0,
						incomplete: false,
						qualified: true,
					},
				},
			};
		});
		await renderApp();

		// APP-1350: the status label stays, no "Approximate".
		expect((await screen.findAllByText("Minimum met")).length).toBeGreaterThan(
			0,
		);
		expect(screen.queryByText("Approximate")).toBeNull();
	});

	it("marks no day as trained without a completed Activity", async () => {
		await renderApp();

		await screen.findByText("Today");
		expect(screen.queryByLabelText(/, trained/)).toBeNull();
	});

	it("marks a day with a completed Activity in the week strip, without changing goals or totals", async () => {
		mockUseTrainingMarkerQuery.mockImplementation(
			(request) =>
				({
					status: "success",
					data: (request as { args: { days: unknown[] } }).args.days.map(
						() => true,
					),
				}) as never,
		);
		mockUseQuery.mockImplementation((reference, _args?) => {
			if (getFunctionName(reference) === "nutritionGoals:forDate") {
				return {
					goals: [{ nutrient: "energy", direction: "max", target: 2000 }],
					basis: "reference",
					effectiveFrom: null,
				};
			}
			return {
				entries: [
					{
						_id: "entry-1",
						meal: "lunch",
						name: { en: "Apple", nl: "Appel" },
						serving: { en: "Piece × 1", nl: "Stuk × 1" },
						nutrients: {
							energy: { kind: "value", amount: 76 },
							protein: { kind: "trace" },
							carbs: { kind: "value", amount: 15 },
							fat: { kind: "absent" },
							saturatedFat: { kind: "value", amount: 0.1 },
							fibre: { kind: "value", amount: 2.7 },
							sugars: { kind: "value", amount: 13.5 },
							salt: { kind: "value", amount: 0.01 },
						},
					},
				],
				totals: {
					energy: {
						amount: 76,
						entryCount: 1,
						valueCount: 1,
						traceCount: 0,
						absentCount: 0,
						incomplete: false,
						qualified: false,
					},
				},
			};
		});

		await renderApp();

		// Present: the marker on the day itself, accessibly described.
		expect(
			(await screen.findAllByLabelText(/, trained/)).length,
		).toBeGreaterThan(0);
		// Unchanged: the same goal progress and food entry a day with no
		// Activity at all would show for this exact diary and goal data — the
		// completed session contributes nothing to either number.
		expect(await screen.findByText("Apple")).toBeTruthy();
		expect(screen.getByText("1,924 kcal left")).toBeTruthy();
		expect(
			screen.getByLabelText("Energy: 76 of 2,000 kcal, 1,924 kcal left"),
		).toBeTruthy();
	});
});

describe("the week strip at the largest text size (APP-1342)", () => {
	it("keeps each day's weekday and date on one line, at a capped scale", async () => {
		jest
			.spyOn(ReactNative, "useWindowDimensions")
			.mockReturnValue({ width: 320, height: 568, scale: 2, fontScale: 3 });
		await renderApp();
		await screen.findByText("Today");

		const today = new Date();
		// The label can go on with markers (", trained"), so match its start.
		const day = screen.getByLabelText(
			new RegExp(`^${diaryDateLabel(todayIsoDate(), "en")}`),
		);
		const weekday = within(day).getByText(
			today.toLocaleDateString("en", { weekday: "short" }).slice(0, 2),
		);
		const date = within(day).getByText(String(today.getDate()));
		for (const text of [weekday, date]) {
			expect(text.props.numberOfLines).toBe(1);
			expect(text.props.maxFontSizeMultiplier).toBe(1.5);
		}
	});
});
