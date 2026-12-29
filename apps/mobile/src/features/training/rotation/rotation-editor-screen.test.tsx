import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import { useMutation, useQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import { useState } from "react";
import type { Id } from "../../../convex/api";
import { renderScreen } from "../../../test-support/render-screen";
import {
	moveEntry,
	RotationEditorScreen,
	removeEntry,
	sameAsBase,
} from "./rotation-editor-screen";

const mockOnline = jest.fn(() => true);
jest.mock("../../../convex/online", () => ({ useOnline: () => mockOnline() }));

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
	mockOnline.mockReturnValue(true);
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
		base: { routineIds: ids, nextIndex: 1 },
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
		expect(save).toHaveBeenCalledWith({
			routineIds: [],
			nextIndex: 0,
			base: { routineIds: ids, nextIndex: 1 },
		}),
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

it("follows the live rotation until the first edit", async () => {
	mockRotation(rotation);
	let refresh = () => {};
	function Host() {
		const [, setTick] = useState(0);
		refresh = () => setTick((tick) => tick + 1);
		return <RotationEditorScreen onClose={jest.fn()} />;
	}
	await renderScreen(<Host />);
	expect(screen.getByLabelText("2. Pull A, Next up")).toBeTruthy();
	// A finish on the watch moves the rotation on.
	mockRotation({ ...rotation, nextIndex: 2 });
	await act(async () => refresh());
	expect(screen.getByLabelText("3. Legs, Next up")).toBeTruthy();
	expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
});

it("needs a connection to save, and keeps the edits", async () => {
	mockRotation(rotation);
	mockOnline.mockReturnValue(false);
	const onClose = jest.fn();
	await renderScreen(<RotationEditorScreen onClose={onClose} />);
	await fireEvent.press(screen.getByLabelText("Add Legs"));
	await fireEvent.press(screen.getByRole("button", { name: "Save" }));
	expect(save).not.toHaveBeenCalled();
	expect(onClose).not.toHaveBeenCalled();
	expect(screen.getByText("4. Legs")).toBeTruthy();
});

it("locks the list while saving, and holds the route", async () => {
	mockRotation(rotation);
	let finish: (value: null) => void = () => {};
	save.mockReturnValue(new Promise((resolve) => (finish = resolve)));
	const onClose = jest.fn();
	const onBusyChange = jest.fn();
	await renderScreen(
		<RotationEditorScreen onClose={onClose} onBusyChange={onBusyChange} />,
	);
	await fireEvent.press(screen.getByLabelText("Add Legs"));
	await fireEvent.press(screen.getByRole("button", { name: "Save" }));
	expect(onBusyChange).toHaveBeenLastCalledWith(true);
	await fireEvent.press(screen.getByLabelText("Add Push A"));
	expect(screen.queryByText("5. Push A")).toBeNull();
	await act(async () => finish(null));
	expect(onBusyChange).toHaveBeenLastCalledWith(false);
	expect(onClose).toHaveBeenCalled();
	expect(save).toHaveBeenCalledTimes(1);
});

it("drops a stale draft and follows the live rotation after a conflict", async () => {
	mockRotation(rotation);
	save.mockRejectedValue(new ConvexError({ code: "operationConflict" }));
	const onClose = jest.fn();
	await renderScreen(<RotationEditorScreen onClose={onClose} />);
	await fireEvent.press(screen.getByLabelText("Add Legs"));
	await fireEvent.press(screen.getByRole("button", { name: "Save" }));
	await waitFor(() => expect(screen.queryByText("4. Legs")).toBeNull());
	expect(onClose).not.toHaveBeenCalled();
	expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
});

it("reports unsaved edits to the route", async () => {
	mockRotation(rotation);
	const onDirtyChange = jest.fn();
	await renderScreen(
		<RotationEditorScreen onClose={jest.fn()} onDirtyChange={onDirtyChange} />,
	);
	expect(onDirtyChange).toHaveBeenLastCalledWith(false);
	await fireEvent.press(screen.getByLabelText("Add Legs"));
	expect(onDirtyChange).toHaveBeenLastCalledWith(true);
});

describe("sameAsBase", () => {
	const base = { routineIds: ids, nextIndex: 1 };
	it("is true once edits are undone, so the editor follows the live rotation", () => {
		expect(sameAsBase({ ids: [...ids], next: 1, base })).toBe(true);
		expect(sameAsBase({ ids: [], next: 0, base: null })).toBe(true);
	});
	it("is false for a changed order or next routine", () => {
		expect(sameAsBase({ ids: [...ids].reverse(), next: 1, base })).toBe(false);
		expect(sameAsBase({ ids, next: 2, base })).toBe(false);
		expect(
			sameAsBase({ ids: ["push"] as Id<"routines">[], next: 0, base: null }),
		).toBe(false);
	});
});

it("checks the connection when Clear is confirmed, not when it opened", async () => {
	mockRotation(rotation);
	let refresh = () => {};
	function Host() {
		const [, setTick] = useState(0);
		refresh = () => setTick((tick) => tick + 1);
		return <RotationEditorScreen onClose={jest.fn()} />;
	}
	await renderScreen(<Host />);
	await fireEvent.press(screen.getByText("Clear rotation"));
	mockOnline.mockReturnValue(false);
	await act(async () => refresh());
	const buttons = screen.getAllByText("Clear rotation");
	await fireEvent.press(buttons[buttons.length - 1]);
	await waitFor(() =>
		expect(screen.getByText("Connect to start or save changes.")).toBeTruthy(),
	);
	expect(save).not.toHaveBeenCalled();
});

it("explains the 20-routine limit and stops offering Add rows when full", async () => {
	const twenty = Array.from({ length: 20 }, (_, index) => ids[index % 3]);
	mockRotation({ routineIds: twenty, nextIndex: 0, next: null });
	await renderScreen(<RotationEditorScreen onClose={jest.fn()} />);
	expect(
		screen.getByText(
			"A rotation holds up to 20 routines. Remove one to add another.",
		),
	).toBeTruthy();
	expect(screen.queryByLabelText("Add Push A")).toBeNull();
	expect(screen.queryByRole("button", { name: "Push A" })).toBeNull();
	expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
	// Removing one entry offers Add again.
	const menus = screen.getAllByRole("button", { name: "Actions for Pull A" });
	await fireEvent.press(menus[menus.length - 1] ?? menus[0]);
	const removes = screen.getAllByText("Remove");
	await fireEvent.press(removes[removes.length - 1] ?? removes[0]);
	expect(
		screen.queryByText(
			"A rotation holds up to 20 routines. Remove one to add another.",
		),
	).toBeNull();
	expect(screen.getByLabelText("Add Push A")).toBeTruthy();
});
