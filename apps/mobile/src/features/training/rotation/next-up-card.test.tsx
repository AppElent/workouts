import { fireEvent, screen } from "@testing-library/react-native";
import { useMutation, useQueries, useQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import { renderScreen } from "../../../test-support/render-screen";
import { NextUpCard } from "./next-up-card";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({
	useRouter: () => ({ push: mockPush }),
}));

const rotation = {
	routineIds: ["push", "pull", "legs"],
	nextIndex: 1,
	next: {
		routineId: "pull",
		name: "Pull A",
		topSet: {
			exerciseName: "Bent-over row",
			weight: 62.5,
			unit: "kg",
			reps: 8,
			timed: false,
			bodyweight: false,
			suggested: true,
		},
	},
};

const none: never[] = [];
/** The rotation, and the active session (null: none; undefined: unknown). */
function mockData(value: unknown, ...rest: [active?: unknown]) {
	const active = rest.length > 0 ? rest[0] : null;
	jest
		.mocked(useQuery)
		.mockImplementation(((reference: never) =>
			getFunctionName(reference) === "rotation:get"
				? value
				: getFunctionName(reference) === "workoutSessions:getActive"
					? active
					: none) as never);
}
function mockMutations() {
	const start = jest.fn().mockResolvedValue("session-1");
	const skip = jest.fn().mockResolvedValue(2);
	const other = jest.fn();
	jest
		.mocked(useMutation)
		.mockImplementation(
			(reference) =>
				(getFunctionName(reference) === "routines:startSession"
					? start
					: getFunctionName(reference) === "rotation:skip"
						? skip
						: other) as never,
		);
	return { start, skip };
}

beforeEach(() => mockPush.mockClear());

it("shows the next routine with its suggested top set, and starts it", async () => {
	mockData(rotation);
	const { start } = mockMutations();
	await renderScreen(<NextUpCard />);
	expect(screen.getByText("Next up · 2 of 3")).toBeTruthy();
	expect(screen.getByText("Pull A")).toBeTruthy();
	expect(screen.getByText("Suggested top set")).toBeTruthy();
	expect(screen.getByText("Bent-over row · 62.5 kg × 8")).toBeTruthy();
	await fireEvent.press(
		screen.getByRole("button", { name: "Start next up: Pull A" }),
	);
	expect(start).toHaveBeenCalledWith({ routineId: "pull" });
	expect(mockPush).toHaveBeenCalledWith({
		pathname: "/session",
		params: { id: "session-1" },
	});
});

it("skips from the position and routine it shows", async () => {
	mockData(rotation);
	const { skip } = mockMutations();
	await renderScreen(<NextUpCard />);
	await fireEvent.press(screen.getByRole("button", { name: "Skip" }));
	expect(skip).toHaveBeenCalledWith({ fromIndex: 1, routineId: "pull" });
});

it("labels a planned top set without a load by its reps", async () => {
	mockData({
		...rotation,
		next: {
			...rotation.next,
			topSet: {
				...rotation.next.topSet,
				weight: 0,
				reps: 1,
				bodyweight: true,
				suggested: false,
			},
		},
	});
	mockMutations();
	await renderScreen(<NextUpCard />);
	expect(screen.getByText("Planned top set")).toBeTruthy();
	expect(screen.getByText("Bent-over row · 1 rep")).toBeTruthy();
});

it.each([
	["without a rotation", null, null],
	["while a session is active", rotation, { _id: "session-1" }],
	["while the active session is unknown", rotation, undefined],
])("shows nothing %s", async (_, value, active) => {
	mockData(value, active);
	mockMutations();
	await renderScreen(<NextUpCard />);
	expect(screen.queryByTestId("next-up")).toBeNull();
});

it("skips once for a double tap, even when the first skip lands in between", async () => {
	mockData(rotation);
	const { skip } = mockMutations();
	await renderScreen(<NextUpCard />);
	// The subscription has moved on by the time the first skip settles.
	mockData({
		...rotation,
		nextIndex: 2,
		next: { ...rotation.next, name: "Legs" },
	});
	await fireEvent.press(screen.getByRole("button", { name: "Skip" }));
	await fireEvent.press(screen.getByRole("button", { name: "Skip" }));
	expect(skip).toHaveBeenCalledTimes(1);
});

it("does not load the routine library", async () => {
	mockData(null);
	mockMutations();
	await renderScreen(<NextUpCard />);
	expect(useQueries).not.toHaveBeenCalled();
});
