import type { NutrientKey, NutrientTotal } from "@foundry/core";
import { fireEvent, screen } from "@testing-library/react-native";
import * as ReactNative from "react-native";
import type { NutrientGoal } from "../../../../data/nutrition-day";
import { renderScreen } from "../../../../test-support/render-screen";
import { DiarySummary } from "./diary-summary";

const total = (amount: number): NutrientTotal => ({
	amount,
	entryCount: amount ? 2 : 0,
	valueCount: amount ? 2 : 0,
	traceCount: 0,
	absentCount: 0,
	incomplete: false,
	qualified: false,
});

const goals = [
	{ nutrient: "energy", direction: "max", target: 2300 },
	{ nutrient: "protein", direction: "min", target: 130 },
	{ nutrient: "fat", direction: "max", target: 70 },
] as NutrientGoal[];

async function renderSummary(
	amounts: Partial<Record<NutrientKey, number>>,
	withGoals: NutrientGoal[] = goals,
) {
	const onSetup = jest.fn();
	const onOpen = jest.fn();
	const totals = Object.fromEntries(
		Object.entries(amounts).map(([key, amount]) => [key, total(amount)]),
	);
	await renderScreen(
		<DiarySummary
			goals={withGoals}
			totals={totals}
			onOpen={onOpen}
			onSetup={onSetup}
		/>,
	);
	return { onSetup, onOpen };
}

describe("the macro layout (APP-1219)", () => {
	it("shows eaten / goal, what is left, and macros as value / target", async () => {
		await renderSummary({ energy: 1460, protein: 92, carbs: 160, fat: 48 });

		expect(screen.getByText("840 kcal left")).toBeTruthy();
		expect(
			screen.getByLabelText("Energy: 1,460 of 2,300 kcal, 840 kcal left"),
		).toBeTruthy();
		expect(screen.getByLabelText("Protein: 92 of 130 g")).toBeTruthy();
		expect(screen.getByLabelText("Fat: 48 of 70 g")).toBeTruthy();
	});

	it("shows a macro without a target as its value alone, without a bar", async () => {
		await renderSummary({ energy: 1460, protein: 92, carbs: 160, fat: 48 });

		const carbs = screen.getByLabelText("Carbohydrates: 160 g");
		const protein = screen.getByLabelText("Protein: 92 of 130 g");
		// The row with a target has its bar as a second child; carbs have none.
		expect(protein.children.length).toBe(2);
		expect(carbs.children.length).toBe(1);
	});

	it("names the missing calorie goal and links to Goals", async () => {
		const { onSetup } = await renderSummary(
			{ energy: 1460, protein: 92 },
			goals.filter((goal) => goal.nutrient !== "energy"),
		);

		expect(screen.getByText("No calorie goal")).toBeTruthy();
		expect(
			screen.getByLabelText("Energy: 1,460 kcal. No calorie goal set."),
		).toBeTruthy();
		await fireEvent.press(screen.getByLabelText("Set a goal"));
		expect(onSetup).toHaveBeenCalled();
	});

	it("keeps its shape with no goals at all", async () => {
		const { onOpen } = await renderSummary({ energy: 900, protein: 40 }, []);

		expect(screen.getByText("No calorie goal")).toBeTruthy();
		expect(screen.getByLabelText("Protein: 40 g")).toBeTruthy();
		await fireEvent.press(screen.getByText("All nutrients"));
		expect(onOpen).toHaveBeenCalled();
	});

	it("says how far over the goal, in words and an arrow", async () => {
		await renderSummary({ energy: 2420, protein: 141, fat: 83 });

		expect(screen.getByText("▲ 120 over goal")).toBeTruthy();
		expect(screen.getByText("2 over target")).toBeTruthy();
	});

	it("says nothing is logged yet on an empty day", async () => {
		await renderSummary({});

		expect(screen.getByText("Nothing logged yet")).toBeTruthy();
	});
});

describe("the macro layout at 320 pt and large text", () => {
	afterEach(() => jest.restoreAllMocks());

	it("stacks the ring above the macros", async () => {
		jest
			.spyOn(ReactNative, "useWindowDimensions")
			.mockReturnValue({ width: 320, height: 640, scale: 3, fontScale: 2 });
		await renderSummary({ energy: 1460, protein: 92 });

		const ring = screen.getByTestId("diary-kcal-ring");
		const row = ring.parent?.parent;
		expect(ReactNative.StyleSheet.flatten(row?.props.style)).toMatchObject({
			flexDirection: "column",
		});
	});
});
