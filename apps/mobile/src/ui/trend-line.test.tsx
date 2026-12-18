import { fireEvent, screen } from "@testing-library/react-native";
import { renderScreen } from "../test-support/render-screen";
import { TrendLine } from "./trend-line";

async function layout() {
	await fireEvent(screen.getByTestId("trend-line-plot"), "layout", {
		nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 160 } },
	});
}

describe("TrendLine", () => {
	it("marks a lone point between gaps so it is not lost (APP-1816)", async () => {
		await renderScreen(
			<TrendLine
				points={[
					{ value: 300, label: "Sep" },
					{ value: null },
					{ value: 290 },
					{ value: 280, label: "Dec" },
				]}
			/>,
		);
		await layout();
		expect(screen.getAllByTestId("trend-lone-point")).toHaveLength(1);
	});

	it("labels the axis with the first and last week, even in a gap", async () => {
		await renderScreen(
			<TrendLine
				points={[
					{ value: 300, label: "Sep" },
					{ value: 290, label: "Oct" },
					{ value: null, label: "Dec" },
				]}
			/>,
		);
		await layout();
		expect(
			screen.getByText("Sep", { includeHiddenElements: true }),
		).toBeTruthy();
		expect(
			screen.getByText("Dec", { includeHiddenElements: true }),
		).toBeTruthy();
		expect(screen.queryAllByTestId("trend-lone-point")).toHaveLength(0);
	});
});
