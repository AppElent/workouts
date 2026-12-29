import { useMutation, useQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import {
	fireEvent,
	screen,
	waitFor,
	within,
} from "expo-router/testing-library";
import { Text } from "react-native";
import * as FirstRunRoute from "../../../../app/(app)/first-run";
import { renderApp } from "../../../test-support/render-app";

const mockUseMutation = jest.mocked(useMutation);
const mockHealthAvailable = jest.fn(() => false);
jest.mock("../../../data/apple-health", () => ({
	...jest.requireActual("../../../data/apple-health"),
	appleHealthAvailable: () => mockHealthAvailable(),
}));

/** Home and Train stand in for the tabs the sheet leads back to. */
const routes = {
	index: { default: () => <Text>Home tab</Text> },
	train: { default: () => <Text>Train tab</Text> },
	"first-run": FirstRunRoute,
	"apple-health": { default: () => <Text>Apple Health screen</Text> },
};

describe("first run sheet", () => {
	it("leads through goals to the diary", async () => {
		const save = jest.fn().mockResolvedValue(undefined);
		mockUseMutation.mockReturnValue(
			save as unknown as ReturnType<typeof useMutation>,
		);
		const app = await renderApp("/first-run", routes);

		expect(await screen.findByText("Welcome to Foundry")).toBeTruthy();
		await fireEvent.press(
			screen.getByRole("button", { name: "Set nutrition goals" }),
		);
		await fireEvent.press(await screen.findByText("Choose a starting point"));
		await fireEvent.press(screen.getByLabelText(/^Reference intake,/));
		await fireEvent.press(screen.getByLabelText("Save goals"));

		await waitFor(() => expect(save).toHaveBeenCalled());
		await waitFor(() => expect(app.getPathname()).toBe("/nutrition"));
		expect(screen.queryByText("Welcome to Foundry")).toBeNull();
	});

	it("offers a workout instead of goals", async () => {
		const app = await renderApp("/first-run", routes);

		await fireEvent.press(
			await screen.findByRole("button", {
				name: "Start with a workout instead",
			}),
		);
		await waitFor(() => expect(app.getPathname()).toBe("/train"));
		expect(screen.getByText("Train tab")).toBeTruthy();
	});

	it("saves a goal per week for the first check-in (APP-2238)", async () => {
		const save = jest.fn().mockResolvedValue(null);
		mockUseMutation.mockReturnValue(
			save as unknown as ReturnType<typeof useMutation>,
		);
		await renderApp("/first-run", routes);

		await fireEvent.press(
			await screen.findByLabelText("Lose a quarter kilo a week"),
		);
		await waitFor(() => expect(save).toHaveBeenCalledWith({ goalRate: -0.25 }));
	});

	it("leaves the goal per week at Maintain when skipped", async () => {
		const save = jest.fn().mockResolvedValue(null);
		mockUseMutation.mockReturnValue(
			save as unknown as ReturnType<typeof useMutation>,
		);
		const app = await renderApp("/first-run", routes);

		expect(
			await screen.findByLabelText("Stay at the same weight"),
		).toBeTruthy();
		await fireEvent.press(screen.getByRole("button", { name: "Skip" }));
		await waitFor(() => expect(app.getPathname()).toBe("/"));
		expect(save).not.toHaveBeenCalled();
	});

	it("goes back to the saved goal per week when saving fails", async () => {
		const save = jest.fn().mockRejectedValue(new Error("offline"));
		mockUseMutation.mockReturnValue(
			save as unknown as ReturnType<typeof useMutation>,
		);
		await renderApp("/first-run", routes);

		const step = await screen.findByTestId("first-run-goal-rate");
		const picker = within(step).getByTestId("swiftui-picker");
		await fireEvent(picker, "selectionChange", "lose025");
		await waitFor(() => expect(save).toHaveBeenCalled());
		await waitFor(() =>
			expect(
				within(step).getByRole("radio", {
					name: "Stay at the same weight",
					selected: true,
				}),
			).toBeTruthy(),
		);
	});

	it("shows the goal per week the account already has", async () => {
		jest
			.mocked(useQuery)
			.mockImplementation(((reference: never) =>
				getFunctionName(reference) === "energyBalance:checkIn"
					? { goalRate: -0.25 }
					: undefined) as never);
		await renderApp("/first-run", routes);

		const step = await screen.findByTestId("first-run-goal-rate");
		expect(
			within(step).getByRole("radio", {
				name: "Lose a quarter kilo a week",
				selected: true,
			}),
		).toBeTruthy();
	});

	it("skips to a usable app", async () => {
		const app = await renderApp("/first-run", routes);

		await fireEvent.press(await screen.findByRole("button", { name: "Skip" }));
		await waitFor(() => expect(app.getPathname()).toBe("/"));
		expect(screen.queryByText("Welcome to Foundry")).toBeNull();
		expect(screen.getByText("Home tab")).toBeTruthy();
	});

	it("offers the Apple Health import as an optional step", async () => {
		mockHealthAvailable.mockReturnValue(true);
		const app = await renderApp("/first-run", routes);

		expect(await screen.findByText("Optional")).toBeTruthy();
		await fireEvent.press(
			screen.getByRole("button", { name: /Import from Apple Health/ }),
		);
		await waitFor(() => expect(app.getPathname()).toBe("/apple-health"));
		mockHealthAvailable.mockReturnValue(false);
	});

	it("leaves the health step out where the phone has no Apple Health", async () => {
		await renderApp("/first-run", routes);

		expect(await screen.findByText("Welcome to Foundry")).toBeTruthy();
		expect(screen.queryByText("Import from Apple Health")).toBeNull();
	});
});
