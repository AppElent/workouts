import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { useMutation, useQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import type { Id } from "../../../convex/api";
import { renderScreen } from "../../../test-support/render-screen";
import {
	moveEntry,
	RotationEditorScreen,
	removeEntry,
} from "./rotation-editor-screen";

const ids = ["push", "pull", "legs"] as Id<"routines">[];
// Stable results, as Convex returns them.
const routines = [
	{ _id: "push", name: "Push A", exercises: [] },
	{ _id: "pull", name: "Pull A", exercises: [] },
	{ _id: "legs", name: "Legs", exercises: [] },
];
const rotation = { routineIds: ids, nextIndex: 1, next: null };
const none: never[] = [];
const save = jest.fn();

function mockRotation(value: unknown) {
	jest
		.mocked(useQuery)
		.mockImplementation(((reference: never) =>
			getFunctionName(reference) === "rotation:get"
				? value
				: getFunctionName(reference) === "routines:list"
					? routines
					: none) as never);
}

beforeEach(() => {
	save.mockReset().mockResolvedValue(null);
	jest.mocked(useMutation).mockImplementation(() => save as never);
});

describe("moveEntry", () => {
	it("keeps the next entry when another moves past it", () => {
		expect(moveEntry(ids, 1, 0, 2)).toEqual({
			ids: ["pull", "legs", "push"],
			next: 0,
		});
	});
	it("follows the next entry when it moves", () => {
		expect(moveEntry(ids, 1, 1, 0)).toEqual({
			ids: ["pull", "push", "legs"],
			next: 0,
		});
	});
});

describe("removeEntry", () => {
	it("keeps the next entry when an earlier one goes", () => {
		expect(removeEntry(ids, 2, 0)).toEqual({ ids: ["pull", "legs"], next: 1 });
	});
	it("makes the following entry next, wrapping", () => {
		expect(removeEntry(ids, 1, 1)).toEqual({ ids: ["push", "legs"], next: 1 });
		expect(removeEntry(ids, 2, 2)).toEqual({ ids: ["push", "pull"], next: 0 });
	});
});

it("shows the order with the next routine marked, and saves an added routine", async () => {
	mockRotation(rotation);
	const onClose = jest.fn();
	await renderScreen(<RotationEditorScreen onClose={onClose} />);
	expect(screen.getByText("1. Push A")).toBeTruthy();
	expect(screen.getByText("2. Pull A")).toBeTruthy();
	expect(screen.getByText("Next up")).toBeTruthy();
	expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
	await fireEvent.press(screen.getByLabelText("Add Push A"));
	expect(screen.getByText("4. Push A")).toBeTruthy();
	await fireEvent.press(screen.getByRole("button", { name: "Save" }));
	expect(save).toHaveBeenCalledWith({
		routineIds: ["push", "pull", "legs", "push"],
		nextIndex: 1,
	});
	await waitFor(() => expect(onClose).toHaveBeenCalled());
});

it("starts empty without a rotation and offers no clear", async () => {
	mockRotation(null);
	await renderScreen(<RotationEditorScreen onClose={jest.fn()} />);
	expect(
		screen.getByText("Add the routines you train, in order."),
	).toBeTruthy();
	expect(screen.getByLabelText("Add Push A")).toBeTruthy();
	expect(screen.queryByText("Clear rotation")).toBeNull();
});

it("clears the rotation after confirming", async () => {
	mockRotation(rotation);
	const onClose = jest.fn();
	await renderScreen(<RotationEditorScreen onClose={onClose} />);
	await fireEvent.press(screen.getByText("Clear rotation"));
	const buttons = screen.getAllByText("Clear rotation");
	await fireEvent.press(buttons[buttons.length - 1]);
	await waitFor(() =>
		expect(save).toHaveBeenCalledWith({ routineIds: [], nextIndex: 0 }),
	);
	expect(onClose).toHaveBeenCalled();
});

it("keeps the edits and stays open when saving fails", async () => {
	mockRotation(rotation);
	save.mockRejectedValue(new Error("offline"));
	const onClose = jest.fn();
	await renderScreen(<RotationEditorScreen onClose={onClose} />);
	await fireEvent.press(screen.getByLabelText("Add Legs"));
	await fireEvent.press(screen.getByRole("button", { name: "Save" }));
	await waitFor(() => expect(save).toHaveBeenCalled());
	expect(onClose).not.toHaveBeenCalled();
	expect(screen.getByText("4. Legs")).toBeTruthy();
});
