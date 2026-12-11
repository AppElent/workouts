import { useMutation, useQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import { router } from "expo-router";
import { act, fireEvent, screen, waitFor } from "expo-router/testing-library";
import * as WodEditorRoute from "../../../../app/(app)/wod-editor";
import * as WodsRoute from "../../../../app/(app)/wods";
import { renderApp } from "../../../test-support/render-app";
import { sheetRootOf } from "../../../test-support/sheet-root";

const wod = {
	_id: "wod-1",
	_creationTime: 1,
	userId: "test-user",
	name: "Monday burner",
	type: "forTime",
	repScheme: "21-15-9",
	timeCapSeconds: 720,
	movements: [{ name: "Thruster", reps: 21 }],
};
const create = jest.fn();
const update = jest.fn();

beforeEach(() => {
	create.mockReset().mockResolvedValue("wod-2");
	update.mockReset().mockResolvedValue(null);
	jest
		.mocked(useQuery)
		.mockImplementation(((ref: never, args: unknown) =>
			args !== "skip" && getFunctionName(ref) === "wods:getById"
				? wod
				: args === "skip"
					? undefined
					: []) as never);
	jest
		.mocked(useMutation)
		.mockImplementation(
			(ref) =>
				(getFunctionName(ref) === "wods:update" ? update : create) as never,
		);
});

async function open(url: "/wod-editor" | "/wod-editor?id=wod-1") {
	const app = await renderApp("/wods", {
		wods: WodsRoute,
		"wod-editor": WodEditorRoute,
	});
	await act(async () => router.push(url));
	return app;
}

it("creates a WOD and closes the editor", async () => {
	const app = await open("/wod-editor");
	expect(screen.getByRole("button", { name: "Create WOD" })).toBeDisabled();
	await fireEvent.changeText(
		screen.getByPlaceholderText("Fran"),
		" Friday burner ",
	);
	await fireEvent.changeText(screen.getByPlaceholderText("Thruster"), "Row");
	await fireEvent.press(screen.getByRole("button", { name: "Create WOD" }));
	await waitFor(() => expect(app.getPathname()).toBe("/wods"));
	expect(create).toHaveBeenCalledWith(
		expect.objectContaining({
			name: "Friday burner",
			type: "forTime",
			movements: [{ name: "Row", reps: undefined }],
		}),
	);
});

it("shows an existing WOD in full and saves the change", async () => {
	const app = await open("/wod-editor?id=wod-1");
	expect(await screen.findByDisplayValue("12")).toBeTruthy();
	expect(screen.getByDisplayValue("21-15-9")).toBeTruthy();
	expect(screen.getByDisplayValue("Thruster")).toBeTruthy();
	await fireEvent.changeText(
		screen.getByDisplayValue("Monday burner"),
		"Tuesday burner",
	);
	await fireEvent.press(screen.getByRole("button", { name: "Save changes" }));
	await waitFor(() => expect(app.getPathname()).toBe("/wods"));
	expect(update).toHaveBeenCalledWith(
		expect.objectContaining({ id: "wod-1", name: "Tuesday burner" }),
	);
});

it("stays open with the typed name when saving fails", async () => {
	create.mockRejectedValue(new Error("offline"));
	const app = await open("/wod-editor");
	await fireEvent.changeText(screen.getByPlaceholderText("Fran"), "Kept");
	await fireEvent.press(screen.getByRole("button", { name: "Create WOD" }));
	await waitFor(() => expect(create).toHaveBeenCalled());
	expect(app.getPathname()).toBe("/wod-editor");
	expect(screen.getByDisplayValue("Kept")).toBeTruthy();
});

it("keeps its root view, which the Start activity sheet needs", async () => {
	await open("/wod-editor");
	expect(sheetRootOf(screen.getByPlaceholderText("Fran"))).toHaveProp(
		"collapsable",
		false,
	);
});
