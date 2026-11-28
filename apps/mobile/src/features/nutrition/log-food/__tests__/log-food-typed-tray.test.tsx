import { useAction } from "convex/react";
import { fireEvent, screen, waitFor } from "expo-router/testing-library";
import { StyleSheet } from "react-native";
import {
	PREFERENCE_KEYS,
	removeLocal,
} from "../../../../local-store/local-store";
import { renderApp } from "../../../../test-support/render-app";
import { isIOS26OrLater } from "../../../../ui/platform";

jest.mock("../../../../ui/platform", () => ({
	isIOS26OrLater: jest.fn(() => false),
}));

const mockIOS26 = jest.mocked(isIOS26OrLater);
afterEach(() => mockIOS26.mockReturnValue(false));

async function openLogFood() {
	await renderApp();
	await fireEvent.press(await screen.findByLabelText("Add food to Breakfast"));
	return screen.getByPlaceholderText("Search foods");
}

function bottomPadding() {
	return StyleSheet.flatten(
		screen.getByTestId("log-food-results").props.contentContainerStyle,
	).paddingBottom as number;
}

describe("typed lines (APP-626)", () => {
	it("recognises a typed list in the search field, with no AI", async () => {
		const describe = jest.fn();
		jest.mocked(useAction).mockReturnValue(describe as never);
		const search = await openLogFood();
		await fireEvent.changeText(search, "2 eggs, 150 g cottage cheese, choc");
		const tray = await screen.findByTestId("log-food-typed-tray");
		expect(tray.props.accessibilityLabel).toMatch(
			/^2 recognised, 1 not recognised, about \d+ kilocalories$/,
		);
		// Jest's window has fontScale 2: large text drops line 2 and keeps the action.
		expect(screen.queryByText(/ · ~\d+ kcal$/)).toBeNull();
		expect(screen.getByText("Review ›")).toBeTruthy();
		// Results are for the part being typed, not the whole sentence.
		expect(screen.getByText("Results for “choc”")).toBeTruthy();
		expect(describe).not.toHaveBeenCalled();
	});

	it("never shows for one plain food", async () => {
		const search = await openLogFood();
		await fireEvent.changeText(search, "apple");
		expect(await screen.findByLabelText("Quick log Apple")).toBeTruthy();
		expect(screen.queryByTestId("log-food-typed-tray")).toBeNull();
	});

	it("shows for one food with an amount, and goes when the search clears", async () => {
		const search = await openLogFood();
		await fireEvent.changeText(search, "150 g apple");
		expect(await screen.findByTestId("log-food-typed-tray")).toBeTruthy();
		await fireEvent.changeText(search, "");
		expect(screen.queryByTestId("log-food-typed-tray")).toBeNull();
	});

	it("opens the review without asking for AI consent", async () => {
		removeLocal(PREFERENCE_KEYS.nutritionAiConsent);
		const search = await openLogFood();
		await fireEvent.changeText(search, "2 eggs, xyzzy");
		await fireEvent.press(await screen.findByTestId("log-food-typed-tray"));
		expect(await screen.findByText("Egg (raw)")).toBeTruthy();
		expect(screen.getByText("Not recognised · won't be logged")).toBeTruthy();
		expect(screen.getByText("Ask for help")).toBeTruthy();
		expect(screen.getByText("Pick yourself")).toBeTruthy();
		expect(screen.getByText("Log 1 item")).toBeTruthy();
		expect(screen.queryByText("Continue")).toBeNull();
	});

	it("keeps the last results clear of the tray above the iOS 26 field", async () => {
		mockIOS26.mockReturnValue(true);
		await renderApp("/nutrition-food?query=2+eggs%2C+xyzzy");
		const tray = await screen.findByTestId("log-food-typed-tray");
		await fireEvent(tray, "layout", {
			nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 52 } },
		});
		// APP-56's 40 + 58 for the floating field, plus the tray and its gap.
		await waitFor(() =>
			expect(bottomPadding()).toBeGreaterThanOrEqual(40 + 58 + 52 + 8),
		);
	});
});
