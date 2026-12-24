/** Where Train now is offered: the exercise page and the library's row menu (APP-871, APP-884). */
import { useMutation, useQueries, useQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import { act, fireEvent, screen, waitFor } from "expo-router/testing-library";
import { Text } from "react-native";
import * as ExerciseRoute from "../../../../../app/(app)/exercise/[id]";
import * as ExerciseSheetRoute from "../../../../../app/(app)/exercise-sheet/[id]";
import * as LibraryRoute from "../../../../../app/(app)/exercises";
import { renderApp } from "../../../../test-support/render-app";

const squat = "shipped:exercise:barbell-back-squat";
const rollout = "shipped:exercise:ab-wheel-rollout";
const mutations = new Map<string, jest.Mock>();
const mutation = (name: string) => {
	if (!mutations.has(name)) mutations.set(name, jest.fn());
	return mutations.get(name) as jest.Mock;
};

function serve(name: string) {
	if (name === "workoutSessions:getActive") return null;
	if (name === "oneRepMaxes:getCurrentForExercise") return null;
	return [];
}
beforeEach(() => {
	mutations.clear();
	jest
		.mocked(useQuery)
		.mockImplementation((...args) => serve(getFunctionName(args[0])));
	jest
		.mocked(useQueries)
		.mockImplementation((queries) =>
			Object.fromEntries(
				Object.entries(queries).map(([key, request]) => [
					key,
					serve(getFunctionName(request.query)),
				]),
			),
		);
	jest.mocked(useMutation).mockImplementation((reference) => {
		const fn = mutation(getFunctionName(reference));
		return Object.assign(fn, {
			withOptimisticUpdate: jest.fn(() => fn),
		}) as never;
	});
});

function Session() {
	return <Text>Session screen</Text>;
}
const routes = {
	exercises: LibraryRoute,
	"exercise/[id]": ExerciseRoute,
	"exercise-sheet/[id]": ExerciseSheetRoute,
	session: { default: Session },
};

/** The row's own pressable: the element carrying its custom actions. */
async function rowFor(name: string) {
	const title = await screen.findByText(name);
	let node = title.parent;
	while (node && !node.props.accessibilityActions) node = node.parent;
	if (!node) throw new Error(`No actionable row for ${name}`);
	return node;
}

it("offers Train now on the exercise page", async () => {
	await renderApp(`/exercise/${squat}`, routes);
	expect(await screen.findByRole("button", { name: "Train now" })).toBeTruthy();
});

it("hides Train now when a session opened the exercise", async () => {
	await renderApp(`/exercise-sheet/${squat}?from=session`, routes);
	expect(await screen.findByText("Barbell Back Squat")).toBeTruthy();
	expect(screen.queryByRole("button", { name: "Train now" })).toBeNull();
});

it("starts from the library's row menu, busy while it writes", async () => {
	let resolve: (id: string) => void = () => {};
	mutation("workoutSessions:create").mockReturnValue(
		new Promise<string>((done) => {
			resolve = done;
		}),
	);
	await renderApp("/exercises", routes);
	await fireEvent(await rowFor("Ab Wheel Rollout"), "accessibilityAction", {
		nativeEvent: { actionName: "train" },
	});
	await waitFor(() =>
		expect(mutation("workoutSessions:create")).toHaveBeenCalledWith({
			exerciseId: rollout,
			name: "Ab Wheel Rollout",
		}),
	);
	expect(screen.getByTestId("exercise-row-training")).toBeTruthy();
	expect(await rowFor("Ab Wheel Rollout")).toHaveProp(
		"accessibilityState",
		expect.objectContaining({ busy: true }),
	);
	await act(async () => resolve("session-1"));
	expect(await screen.findByText("Session screen")).toBeTruthy();
});
