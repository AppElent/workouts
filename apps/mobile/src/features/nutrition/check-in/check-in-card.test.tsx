import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { useMutation, useQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import {
	PREFERENCE_KEYS,
	removeLocal,
	writeLocal,
} from "../../../local-store/local-store";
import { renderScreen } from "../../../test-support/render-screen";
import { CheckInCard } from "./check-in-card";
import { missingText, rateKey, sparseText, trendText } from "./check-in-format";
import { WeighInField } from "./weigh-in-field";

const ready = {
	estimate: {
		status: "ready" as const,
		from: "2026-12-11",
		to: "2026-12-31",
		completeDays: 14,
		weighInDays: 9,
		averageIntake: 2100,
		expenditure: 2540,
		trendWeight: 81.24,
		weeklyChangeKg: -0.4,
		proposedTarget: 2270,
		floored: false,
		lowDays: ["2026-12-21"],
	},
	goalRate: -0.25,
	weighedInToday: true,
	effectiveFrom: "2027-01-04",
	currentTarget: 2000,
	applied: false,
};

const sparse = {
	estimate: {
		status: "notEnoughData" as const,
		from: "2026-12-11",
		to: "2026-12-31",
		completeDays: 6,
		weighInDays: 2,
		missing: { completeDays: 4, weighIns: 2 },
	},
	goalRate: 0,
	weighedInToday: false,
	effectiveFrom: "2027-01-04",
	currentTarget: null,
	applied: false,
};

function answer(checkIn: unknown) {
	jest
		.mocked(useQuery)
		.mockImplementation(((reference: never) =>
			getFunctionName(reference) === "energyBalance:checkIn"
				? checkIn
				: []) as never);
}

/** Every mutation the card makes, by function name. */
function mutations() {
	const calls: Record<string, unknown[]> = {};
	jest.mocked(useMutation).mockImplementation(((reference: never) => {
		const name = getFunctionName(reference);
		return jest.fn(async (args: unknown) => {
			calls[name] = [...(calls[name] ?? []), args];
			return name === "energyBalance:accept"
				? { effectiveFrom: "2027-01-04", target: 2270 }
				: null;
		});
	}) as never);
	return calls;
}

describe("CheckInCard", () => {
	afterEach(() => removeLocal(PREFERENCE_KEYS.locale));

	it("shows the estimate and applies the proposal from next Monday", async () => {
		answer(ready);
		const calls = mutations();
		await renderScreen(<CheckInCard place="week" />);
		expect(screen.getByText("2,540")).toBeTruthy();
		expect(screen.getByText(/▼ 0\.4 kg a week/)).toBeTruthy();
		expect(
			screen.getByText("Based on 14 complete days and 9 weigh-ins."),
		).toBeTruthy();
		expect(screen.getByText(/1 low day/)).toBeTruthy();
		expect(
			screen.getByLabelText(/New calorie goal, 2,270 kcal, now 2,000/),
		).toBeTruthy();
		await fireEvent.press(screen.getByTestId("check-in-apply"));
		await waitFor(() =>
			expect(calls["energyBalance:accept"]).toEqual([
				expect.objectContaining({ proposedTarget: 2270 }),
			]),
		);
	});

	it("saves a new goal rate and stops counting low days", async () => {
		answer(ready);
		const calls = mutations();
		await renderScreen(<CheckInCard place="week" />);
		await fireEvent.press(screen.getByLabelText("Lose half a kilo a week"));
		await fireEvent.press(screen.getByText("Don't count them"));
		await waitFor(() => {
			expect(calls["energyBalance:setGoalRate"]).toEqual([{ goalRate: -0.5 }]);
			expect(calls["energyBalance:setDayCounted"]).toEqual([
				{ date: "2026-12-21", counted: false },
			]);
		});
	});

	it("saves the last goal rate tapped while an earlier save runs", async () => {
		answer(ready);
		const saved: unknown[] = [];
		let release: (() => void) | undefined;
		jest.mocked(useMutation).mockImplementation(((reference: never) =>
			jest.fn(async (args: unknown) => {
				if (getFunctionName(reference) !== "energyBalance:setGoalRate")
					return null;
				saved.push(args);
				if (saved.length === 1)
					await new Promise<void>((resolve) => {
						release = resolve;
					});
				return null;
			})) as never);
		await renderScreen(<CheckInCard place="week" />);
		await fireEvent.press(screen.getByLabelText("Lose half a kilo a week"));
		await fireEvent.press(screen.getByLabelText("Gain a quarter kilo a week"));
		release?.();
		await waitFor(() =>
			expect(saved).toEqual([{ goalRate: -0.5 }, { goalRate: 0.25 }]),
		);
	});

	it("with jumping weights proposes nothing and says what to check", async () => {
		answer({
			...sparse,
			estimate: {
				status: "unsteady" as const,
				from: "2026-12-11",
				to: "2026-12-31",
				completeDays: 14,
				weighInDays: 5,
				weeklyChangeKg: -12,
			},
		});
		await renderScreen(<CheckInCard place="week" />);
		expect(screen.getByText("Your weights jump too much")).toBeTruthy();
		expect(screen.queryByTestId("check-in-apply")).toBeNull();
	});

	it("once applied shows the new goal without a button", async () => {
		// Logging after Accept moved the proposal; the saved goal is what shows.
		answer({
			...ready,
			applied: true,
			currentTarget: 2130,
			estimate: { ...ready.estimate, proposedTarget: 2090 },
		});
		await renderScreen(<CheckInCard place="week" />);
		expect(screen.queryByTestId("check-in-apply")).toBeNull();
		expect(screen.getByLabelText(/New goal from/)).toBeTruthy();
		expect(screen.getByText("2,130")).toBeTruthy();
		expect(screen.queryByText("2,090")).toBeNull();
	});

	it("with too little data says what is missing and offers the weigh-in", async () => {
		answer(sparse);
		await renderScreen(<CheckInCard place="week" />);
		expect(screen.getByText("Not enough data yet")).toBeTruthy();
		expect(
			screen.getByText(
				"4 more complete days and 2 more weigh-ins needed to estimate your expenditure.",
			),
		).toBeTruthy();
		expect(screen.getByLabelText("Complete days, 6 of 10")).toBeTruthy();
		expect(screen.getByTestId("check-in-weigh-in")).toBeTruthy();
	});

	it("after a first weigh-in confirms it and says it counts from tomorrow (APP-2241)", async () => {
		answer({
			...sparse,
			estimate: {
				...sparse.estimate,
				completeDays: 0,
				weighInDays: 0,
				missing: { completeDays: 10, weighIns: 4 },
			},
			weighedInToday: true,
			todayWeight: 82.4,
			weighInDaysTomorrow: 1,
		});
		await renderScreen(<CheckInCard place="week" />);
		expect(screen.getByText("11 Dec – 31 Dec")).toBeTruthy();
		expect(
			screen.getByText("Today's weight is saved: 82.4\u00a0kg"),
		).toBeTruthy();
		expect(
			screen.getByText(
				"It counts from tomorrow. The check-in uses full days only, up to yesterday.",
			),
		).toBeTruthy();
		expect(
			screen.getByText(
				"After today's weigh-in, 10 more complete days and 3 more weigh-ins needed to estimate your expenditure.",
			),
		).toBeTruthy();
		expect(
			screen.getByLabelText("Weigh-ins, 0 of 4 · +1 tomorrow"),
		).toBeTruthy();
		expect(screen.queryByTestId("check-in-weigh-in")).toBeNull();
	});

	it("says the same in Dutch, with the weight's decimal comma", async () => {
		writeLocal(PREFERENCE_KEYS.locale, "nl");
		answer({
			...sparse,
			weighedInToday: true,
			todayWeight: 82.4,
			weighInDaysTomorrow: 3,
		});
		await renderScreen(<CheckInCard place="week" />);
		expect(
			screen.getByText("Gewicht van vandaag opgeslagen: 82,4\u00a0kg"),
		).toBeTruthy();
		// Jest reports fontScale 2: the check sits above the text at the same
		// size, so the line keeps the full width (APP-2363).
		expect(screen.getByTestId("check-in-saved-today")).toHaveStyle({
			flexDirection: "column",
		});
		expect(
			screen.getByText(
				"Het telt vanaf morgen mee. De check-in gebruikt alleen hele dagen, tot en met gisteren.",
			),
		).toBeTruthy();
		expect(
			screen.getByText(
				"Na het weegmoment van vandaag nog 4 complete dagen en 1 weegmoment nodig om je verbruik te schatten.",
			),
		).toBeTruthy();
		expect(
			screen.getByLabelText("Weegmomenten, 2 van 4 · +1 morgen"),
		).toBeTruthy();
	});

	it("promises no gain when a weight leaves the window tomorrow", async () => {
		answer({
			...sparse,
			estimate: {
				...sparse.estimate,
				completeDays: 10,
				weighInDays: 3,
				missing: { completeDays: 0, weighIns: 1 },
			},
			weighedInToday: true,
			todayWeight: 82.4,
			weighInDaysTomorrow: 3,
		});
		await renderScreen(<CheckInCard place="week" />);
		expect(screen.getByLabelText("Weigh-ins, 3 of 4")).toBeTruthy();
		expect(
			screen.getByText(
				"After today's weigh-in, 1 more weigh-in needed to estimate your expenditure.",
			),
		).toBeTruthy();
	});

	it("confirms the weigh-in without its value from an older server", async () => {
		answer({ ...sparse, weighedInToday: true });
		await renderScreen(<CheckInCard place="week" />);
		expect(screen.getByText("Today's weight is saved")).toBeTruthy();
		// Without tomorrow's count a weight leaving the window could cancel
		// today's, so no gain is promised.
		expect(screen.getByLabelText("Weigh-ins, 2 of 4")).toBeTruthy();
	});

	it("on Home shows only a proposal that is not applied yet", async () => {
		answer(sparse);
		await renderScreen(<CheckInCard place="home" />);
		expect(screen.queryByTestId("check-in")).toBeNull();
		answer({ ...ready, applied: true });
		await renderScreen(<CheckInCard place="home" />);
		expect(screen.queryByTestId("check-in")).toBeNull();
		answer(ready);
		await renderScreen(<CheckInCard place="home" />);
		expect(screen.getByTestId("check-in")).toBeTruthy();
	});
});

describe("WeighInField", () => {
	it("saves one weight in kg with one tap", async () => {
		const calls = mutations();
		await renderScreen(<WeighInField testID="w" />);
		await fireEvent.changeText(screen.getByTestId("w-input"), "81.4");
		await fireEvent.press(screen.getByTestId("w-save"));
		await waitFor(() =>
			expect(calls["bodyMetrics:add"]).toEqual([{ weight: 81.4, unit: "kg" }]),
		);
	});

	it("refuses an implausible weight", async () => {
		const calls = mutations();
		await renderScreen(<WeighInField testID="w" />);
		await fireEvent.changeText(screen.getByTestId("w-input"), "8");
		await fireEvent.press(screen.getByTestId("w-save"));
		expect(
			await screen.findByText("Enter a weight between 20 and 400 kg."),
		).toBeTruthy();
		expect(calls["bodyMetrics:add"]).toBeUndefined();
	});
});

describe("check-in format", () => {
	const copy = {
		trendDown: "▼ {value} kg a week",
		trendUp: "▲ {value} kg a week",
		trendSame: "= steady",
		moreDays: {
			one: "1 more complete day",
			other: "{count} more complete days",
		},
		moreWeighIns: { one: "1 more weigh-in", other: "{count} more weigh-ins" },
		and: "{first} and {second}",
	} as never;

	it("words the trend neutrally", () => {
		expect(trendText(-0.42, "nl-NL", copy)).toBe("▼ 0,4 kg a week");
		expect(trendText(0.3, "en-GB", copy)).toBe("▲ 0.3 kg a week");
		expect(trendText(0.02, "en-GB", copy)).toBe("= steady");
	});

	it("names only what is missing", () => {
		expect(missingText({ completeDays: 0, weighIns: 1 }, "en", copy)).toBe(
			"1 more weigh-in",
		);
		expect(missingText({ completeDays: 1, weighIns: 3 }, "en", copy)).toBe(
			"1 more complete day and 3 more weigh-ins",
		);
	});

	it("counts today's weigh-in as pending, not as asked for", () => {
		const words = {
			...(copy as object),
			sparseBody: "{missing} needed.",
			sparseBodyAfterToday: "After today's weigh-in, {missing} needed.",
			sparseBodyWeighInsDone: "Enough weigh-ins.",
		} as never;
		expect(
			sparseText({ completeDays: 2, weighIns: 1 }, null, "en", words),
		).toBe("2 more complete days and 1 more weigh-in needed.");
		expect(sparseText({ completeDays: 2, weighIns: 1 }, 0, "en", words)).toBe(
			"After today's weigh-in, 2 more complete days needed.",
		);
		expect(sparseText({ completeDays: 0, weighIns: 1 }, 0, "en", words)).toBe(
			"Enough weigh-ins.",
		);
		// A weight leaving the window cancels today's.
		expect(sparseText({ completeDays: 0, weighIns: 1 }, 1, "en", words)).toBe(
			"After today's weigh-in, 1 more weigh-in needed.",
		);
		expect(sparseText({ completeDays: 3, weighIns: 0 }, 0, "en", words)).toBe(
			"3 more complete days needed.",
		);
	});

	it("maps an unknown rate to maintain", () => {
		expect(rateKey(-0.25)).toBe("lose025");
		expect(rateKey(0.7)).toBe("maintain");
	});
});
