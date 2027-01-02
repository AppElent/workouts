import { isHealthDataAvailable } from "@kingstinct/react-native-healthkit";
import { useConvex, useMutation, useQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import { fireEvent, screen } from "expo-router/testing-library";
import * as ReactNative from "react-native";
import { renderApp } from "../../test-support/render-app";
import { leadingInset } from "../../test-support/surface-inset";
import { metrics } from "../../theme";

const defaultQuery = jest.mocked(useQuery).getMockImplementation() as (
	...args: Parameters<typeof useQuery>
) => unknown;
const defaultMutation = jest.mocked(useMutation).getMockImplementation();

jest.mock("expo-updates", () => ({
	...jest.requireActual("expo-updates"),
	isEnabled: true,
	isEmbeddedLaunch: true,
	channel: "preview",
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

	it("keeps the test-data section off the grouped section's edges", async () => {
		jest
			.mocked(useQuery)
			.mockImplementation(((reference: never, args: never) =>
				getFunctionName(reference) === "testData:availability"
					? { available: true }
					: defaultQuery(reference, args)) as never);
		await renderApp("/profile");

		const action = await screen.findByText("Load test data");
		expect(leadingInset(action)).toBeGreaterThanOrEqual(metrics.cardInset);
		expect(
			leadingInset(screen.getByText("Alex Athlete")),
		).toBeGreaterThanOrEqual(metrics.cardInset);
	});
});

describe("Profile › Test data (APP-2265)", () => {
	const load = jest.fn();
	const clear = jest.fn();
	beforeEach(() => {
		load.mockReset().mockResolvedValue({ libraryIds: ["test-oats"] });
		clear.mockReset().mockResolvedValue({ libraryIds: [] });
		jest
			.mocked(useQuery)
			.mockImplementation(((reference: never, args: never) =>
				getFunctionName(reference) === "testData:availability"
					? { available: true }
					: defaultQuery(reference, args)) as never);
		jest
			.mocked(useMutation)
			.mockImplementation(((reference: never) =>
				getFunctionName(reference) === "testData:load"
					? load
					: getFunctionName(reference) === "testData:clear"
						? clear
						: defaultMutation?.(reference)) as never);
	});
	afterEach(() => {
		jest.mocked(useQuery).mockImplementation(defaultQuery as never);
		jest.mocked(useMutation).mockImplementation(defaultMutation as never);
	});

	it("hides the section from an account that is not allowed", async () => {
		jest
			.mocked(useQuery)
			.mockImplementation(((reference: never, args: never) =>
				getFunctionName(reference) === "testData:availability"
					? { available: false }
					: defaultQuery(reference, args)) as never);
		await renderApp("/profile");
		expect(await screen.findByText("Alex Athlete")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Load test data" })).toBeNull();
	});

	it("loads test data after confirming and reads the changed foods back", async () => {
		await renderApp("/profile");
		await fireEvent.press(
			await screen.findByRole("button", { name: "Load test data" }),
		);
		expect(await screen.findByText(/Your other data stays\./)).toBeTruthy();
		await fireEvent.press(screen.getByRole("button", { name: "Load" }));
		expect(await screen.findByText("Test data loaded")).toBeTruthy();
		expect(load).toHaveBeenCalledWith({
			today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
			expectedSubject: "test-user",
		});
		expect(jest.mocked(useConvex)().query).toHaveBeenCalledWith(
			expect.anything(),
			{ ids: ["test-oats"] },
		);
		expect(clear).not.toHaveBeenCalled();
	});

	it("clears test data after confirming and shows a refusal", async () => {
		clear.mockRejectedValueOnce(new Error("offline"));
		await renderApp("/profile");
		await fireEvent.press(
			await screen.findByRole("button", { name: "Clear test data" }),
		);
		await fireEvent.press(screen.getByRole("button", { name: "Clear" }));
		expect(
			await screen.findByText("That didn't work. Try again."),
		).toBeTruthy();
		await fireEvent.press(
			screen.getByRole("button", { name: "Clear test data" }),
		);
		await fireEvent.press(screen.getByRole("button", { name: "Clear" }));
		expect(await screen.findByText("Test data cleared")).toBeTruthy();
		expect(clear).toHaveBeenLastCalledWith({ expectedSubject: "test-user" });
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
