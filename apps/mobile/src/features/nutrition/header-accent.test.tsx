import { screen } from "@testing-library/react-native";
import { renderThemed as render } from "../../test-support/render-themed";
import { lightColors } from "../../theme/tokens";
import { NutritionHeaderMenu } from "./components/nutrition-header-menu.ios";
import { DiaryDatePicker } from "./diary/components/diary-date-picker.ios";
import { WeekDatePicker } from "./week/components/week-date-picker.ios";
import { WeekMenu } from "./week/components/week-menu.ios";

// The Nutrition and weekly review headers carry SwiftUI controls in glass
// capsules. They draw what can be tapped in the accent, like every other
// header action (APP-1228, APP-1289); the title keeps the text colour.
const noop = () => {};

it.each([
	[
		"Nutrition",
		<NutritionHeaderMenu
			key="nutrition"
			label="More"
			closeLabel="Close"
			weekOverviewLabel="Week"
			foodLibraryLabel="Library"
			settingsLabel="Settings"
			assistanceLabel="Assistance"
			goalsLabel="Goals"
			dataSourcesLabel="Sources"
			onOpenWeekOverview={noop}
			onOpenFoodLibrary={noop}
			onOpenSettings={noop}
			onOpenAssistance={noop}
			onOpenGoals={noop}
			onToggleDataSources={noop}
		/>,
	],
	[
		"weekly review",
		<WeekMenu
			key="week"
			label="More"
			openTodayLabel="Open today"
			goalsLabel="Goals"
			onOpenToday={noop}
			onOpenGoals={noop}
		/>,
	],
])("draws the %s … menu in the accent", async (_, menu) => {
	await render(menu);
	expect(screen.getByText("ellipsis").props.color).toBe(lightColors.accent);
});

it.each([
	[
		"Nutrition",
		<DiaryDatePicker
			key="diary"
			date="2026-12-05"
			onSelect={noop}
			label="Choose day"
		/>,
	],
	[
		"weekly review",
		<WeekDatePicker
			key="week"
			weekStart="2026-11-30"
			today="2026-12-05"
			locale="en"
			label="Choose day"
			hint="Hint"
			todayLabel="This week"
			onSelect={noop}
		/>,
	],
])("draws the %s calendar button in the accent", async (_, picker) => {
	await render(picker);
	expect(screen.getByLabelText("Choose day").props.modifiers).toContainEqual(
		expect.objectContaining({
			type: "foregroundStyle",
			args: expect.arrayContaining([lightColors.accent]),
		}),
	);
});
