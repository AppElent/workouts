import { isHealthDataAvailable } from "@kingstinct/react-native-healthkit";
import { useQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import { fireEvent, screen } from "expo-router/testing-library";
import * as ReactNative from "react-native";
import { renderApp } from "../../test-support/render-app";
import { leadingInset } from "../../test-support/surface-inset";
import { metrics } from "../../theme";

const defaultQuery = jest.mocked(useQuery).getMockImplementation() as (
	...args: Parameters<typeof useQuery>
) => unknown;

jest.mock("expo-updates", () => ({
	...jest.requireActual("expo-updates"),
	isEnabled: true,
	isEmbeddedLaunch: true,
	channel: "preview",
}));
// The (app) layout owns the reset provider; screen tests mount below it.
jest.mock("../local-data/account-data-maintenance-provider", () => ({
	...jest.requireActual("../local-data/account-data-maintenance-provider"),
	useTestDataReset: () => () => {},
}));
const mockSignOut = jest.fn();
jest.mock("@clerk/expo", () => ({
	useAuth: () => ({
		userId: "test-user",
		isLoaded: true,
		isSignedIn: true,
		signOut: mockSignOut,
	}),
	useUser: () => ({
		user: {
			fullName: "Alex Athlete",
			primaryEmailAddress: { emailAddress: "alex@example.test" },
			imageUrl: null,
		},
	}),
}));

it("shows the signed-in identity without placeholder totals, and always confirms sign-out", async () => {
	await renderApp("/profile");
	expect(await screen.findByText("Alex Athlete")).toBeTruthy();
	expect(screen.getByText("alex@example.test")).toBeTruthy();
	expect(screen.getByText(/^Version .*no update · preview$/)).toBeTruthy();
	expect(screen.queryByText("142")).toBeNull();
	expect(screen.queryByText("—")).toBeNull();
	await fireEvent.press(screen.getByRole("button", { name: "Sign out" }));
	expect(await screen.findByText("Sign out?")).toBeTruthy();
	expect(mockSignOut).not.toHaveBeenCalled();
	await fireEvent.press(screen.getByRole("button", { name: "Cancel" }));
	expect(mockSignOut).not.toHaveBeenCalled();
});

describe("Profile at 320 pt and accessibility text (APP-1228)", () => {
	beforeEach(() => {
		jest
			.spyOn(ReactNative, "useWindowDimensions")
			.mockReturnValue({ width: 320, height: 640, scale: 3, fontScale: 2 });
	});
	afterEach(() => {
		jest.restoreAllMocks();
		jest.mocked(useQuery).mockImplementation(defaultQuery as never);
	});

	it("keeps the test-data refusal off the grouped section's edges", async () => {
		jest
			.mocked(useQuery)
			.mockImplementation(((reference: never, args: never) =>
				getFunctionName(reference) === "testData:availability"
					? { available: true, blocker: "hostedWorkout" }
					: defaultQuery(reference, args)) as never);
		await renderApp("/profile");

		const refusal = await screen.findByText(
			/^This account is involved in a Hosted Workout\./,
		);
		expect(leadingInset(refusal)).toBeGreaterThanOrEqual(metrics.cardInset);
		expect(
			leadingInset(screen.getByText("Alex Athlete")),
		).toBeGreaterThanOrEqual(metrics.cardInset);
	});
});

describe("Profile › Apple Health (APP-1812)", () => {
	it("hides the row where Health is unavailable", async () => {
		jest.mocked(isHealthDataAvailable).mockReturnValue(false);
		await renderApp("/profile");
		expect(await screen.findByText("Alex Athlete")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Apple Health" })).toBeNull();
	});

	it("shows the row, off until the review is done, where Health is available", async () => {
		jest.mocked(isHealthDataAvailable).mockReturnValue(true);
		await renderApp("/profile");
		const row = await screen.findByRole("button", { name: "Apple Health" });
		expect(row.props.accessibilityValue).toEqual({ text: "Off" });
	});
});
