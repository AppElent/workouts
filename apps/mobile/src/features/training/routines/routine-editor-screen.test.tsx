import { SHIPPED_EXERCISES } from "@foundry/core/exercises";
import { useMutation, useQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import { router } from "expo-router";
import { act, fireEvent, screen, waitFor } from "expo-router/testing-library";
import * as RoutineRoute from "../../../../app/(app)/routine-editor";
import * as WodsRoute from "../../../../app/(app)/wods";
import { renderApp } from "../../../test-support/render-app";

const [exercise] = SHIPPED_EXERCISES;
const routine = {
	_id: "routine-1",
	name: "Push day",
	exercises: [
		{
			exerciseId: exercise._id,
			exerciseName: exercise.name,
			defaultSets: 3,
			defaultReps: 8,
			defaultWeight: 60,
		},
	],
};
// Stable results, as Convex returns them.
const routines = [routine];
const none: never[] = [];
const create = jest.fn();
const update = jest.fn();

beforeEach(() => {
	create.mockReset().mockResolvedValue("routine-2");
	update.mockReset().mockResolvedValue(null);
	jest
		.mocked(useQuery)
		.mockImplementation(((ref: never, args: unknown) =>
			args === "skip"
				? undefined
				: getFunctionName(ref) === "routines:list"
					? routines
					: none) as never);
	jest
		.mocked(useMutation)
		.mockImplementation((reference) =>
			Object.assign(
				getFunctionName(reference) === "routines:update" ? update : create,
				{ withOptimisticUpdate: jest.fn() },
			),
		);
});

async function open(url: "/routine-editor" | "/routine-editor?id=routine-1") {
	const app = await renderApp("/wods", {
		wods: WodsRoute,
		"routine-editor": RoutineRoute,
	});
	await act(async () => router.push(url));
	return app;
}

it("shows an empty form for a new routine and needs an exercise to save", async () => {
	await open("/routine-editor");
	await fireEvent.changeText(screen.getByLabelText("Routine name"), "Legs");
	expect(screen.getByText("Add exercise")).toBeTruthy();
	expect(screen.getByRole("button", { name: "Create routine" })).toBeDisabled();
});

it("centers the native suggestion switch in the routine row", async () => {
	await open("/routine-editor?id=routine-1");
	expect(screen.getByTestId("routine-load-suggestions")).toHaveStyle({
		alignSelf: "center",
	});
});

it("shows an existing routine in full, saves it and closes the editor", async () => {
	const app = await open("/routine-editor?id=routine-1");
	expect(screen.getByText(exercise.name)).toBeTruthy();
	await fireEvent.changeText(
		screen.getByDisplayValue("Push day"),
		"Push day B",
	);
	await fireEvent.press(screen.getByRole("button", { name: "Save changes" }));
	await waitFor(() => expect(app.getPathname()).toBe("/wods"));
	expect(update).toHaveBeenCalledWith({
		id: "routine-1",
		name: "Push day B",
		exercises: [
			{
				exerciseId: exercise._id,
				defaultSets: 3,
				defaultReps: 8,
				defaultWeight: 60,
			},
		],
		loadSuggestions: true,
	});
});
