import { screen, within } from "@testing-library/react-native";
import * as ReactNative from "react-native";
import { LocaleProvider } from "../../../../i18n";
import { renderThemed } from "../../../../test-support/render-themed";
import { WeekStrip } from "./week-strip";

jest.mock("../../diary/use-logged-diary-dates", () => ({
	useLoggedDiaryDates: () => new Set<string>(),
}));

describe("the week strip at the largest text size (APP-1349)", () => {
	afterEach(() => jest.restoreAllMocks());

	it("keeps each week's label and number on one line, at a capped scale", async () => {
		jest
			.spyOn(ReactNative, "useWindowDimensions")
			.mockReturnValue({ width: 320, height: 568, scale: 2, fontScale: 3 });
		await renderThemed(
			<WeekStrip
				weeks={["2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07"]}
				selected="2026-12-07"
				onSelect={jest.fn()}
			/>,
			{ wrapper: LocaleProvider },
		);

		const chip = screen.getByLabelText("Week 50, 0 of 7 days logged");
		for (const text of [
			within(chip).getByText("WK"),
			within(chip).getByText("50"),
		]) {
			expect(text.props.numberOfLines).toBe(1);
			expect(text.props.maxFontSizeMultiplier).toBe(1.5);
		}
	});
});
