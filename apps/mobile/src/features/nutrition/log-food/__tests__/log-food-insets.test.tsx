import { screen } from "expo-router/testing-library";
import * as ReactNative from "react-native";
import { renderApp } from "../../../../test-support/render-app";
import { leadingInset } from "../../../../test-support/surface-inset";
import { metrics, spacing } from "../../../../theme";
import { isIOS26OrLater } from "../../../../ui/platform";

jest.mock("../../../../ui/platform", () => ({
	isIOS26OrLater: jest.fn(() => false),
}));

const mockIOS26 = jest.mocked(isIOS26OrLater);

describe("food search at 320 pt and accessibility text (APP-1228)", () => {
	beforeEach(() => {
		jest
			.spyOn(ReactNative, "useWindowDimensions")
			.mockReturnValue({ width: 320, height: 640, scale: 3, fontScale: 2 });
	});
	afterEach(() => {
		jest.restoreAllMocks();
		mockIOS26.mockReturnValue(false);
	});

	it("keeps Save as note off the screen edge, in line with the filter chips", async () => {
		mockIOS26.mockReturnValue(true);
		await renderApp("/nutrition-food?meal=breakfast&query=apple");

		const note = await screen.findByText("Save as note");
		expect(leadingInset(note)).toBeGreaterThanOrEqual(spacing.md);
	});

	it("keeps result rows off their grouped surface's edges", async () => {
		await renderApp("/nutrition-food?meal=breakfast&query=apple");

		const row = await screen.findByText("Apple");
		expect(leadingInset(row)).toBeGreaterThanOrEqual(metrics.cardInset);
	});
});
