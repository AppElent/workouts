import {
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import { beforeEach, expect, it, vi } from "vitest";
import { ConfirmDialogProvider } from "#/components/ui/confirm-dialog";
import { ToastHost } from "#/components/ui/toast";
import { LocaleProvider } from "#/lib/i18n";
import { RotationEditorModal } from "./RotationEditorModal";

const mocks = vi.hoisted(() => ({
	rotation: undefined as unknown,
	online: true,
	save: vi.fn(),
}));

const routines = [
	{ _id: "push", name: "Push A", exercises: [] },
	{ _id: "pull", name: "Pull A", exercises: [] },
	{ _id: "legs", name: "Legs", exercises: [] },
];

vi.mock("convex/react", () => ({
	useQuery: (reference: never, args: unknown) =>
		args === "skip"
			? undefined
			: getFunctionName(reference) === "rotation:get"
				? mocks.rotation
				: routines,
	useMutation: () => mocks.save,
	useConvexConnectionState: () => ({ isWebSocketConnected: mocks.online }),
}));

const live = { routineIds: ["push", "pull"], nextIndex: 1, next: null };

beforeEach(() => {
	mocks.rotation = live;
	mocks.online = true;
	mocks.save.mockReset().mockResolvedValue(null);
});

function setup(onClose = vi.fn()) {
	const view = render(
		<LocaleProvider initialLocale="en">
			<ToastHost>
				<ConfirmDialogProvider>
					<RotationEditorModal open onClose={onClose} />
				</ConfirmDialogProvider>
			</ToastHost>
		</LocaleProvider>,
	);
	return { ...view, onClose };
}

const button = (name: string) =>
	screen.getByRole("button", { name }) as HTMLButtonElement;
it("shows the order with the next routine marked, and saves an added routine", async () => {
	const { onClose } = setup();
	expect(screen.getByText("1. Push A")).toBeTruthy();
	expect(screen.getByText("2. Pull A")).toBeTruthy();
	expect(screen.getByText("Next up")).toBeTruthy();
	expect(button("Save").disabled).toBe(true);
	fireEvent.click(button("Add Push A"));
	expect(screen.getByText("3. Push A")).toBeTruthy();
	fireEvent.click(button("Save"));
	await waitFor(() => expect(onClose).toHaveBeenCalled());
	expect(mocks.save).toHaveBeenCalledWith({
		routineIds: ["push", "pull", "push"],
		nextIndex: 1,
		base: { routineIds: ["push", "pull"], nextIndex: 1 },
	});
});

it("moves, makes next and removes, and undoing an edit cleans the editor", () => {
	setup();
	fireEvent.click(button("Move 1. Push A down"));
	expect(screen.getByText("1. Pull A")).toBeTruthy();
	expect(button("Save").disabled).toBe(false);
	fireEvent.click(button("Move 2. Push A up"));
	expect(screen.getByText("1. Push A")).toBeTruthy();
	expect(button("Save").disabled).toBe(true);
	fireEvent.click(button("Make 1. Push A next"));
	expect(button("Make 1. Push A next").disabled).toBe(true);
	fireEvent.click(button("Remove 2. Pull A"));
	expect(screen.queryByText("2. Pull A")).toBeNull();
});

it("follows the live rotation until the first edit", () => {
	const { rerender } = setup();
	mocks.rotation = { ...live, nextIndex: 0 };
	rerender(
		<LocaleProvider initialLocale="en">
			<ToastHost>
				<ConfirmDialogProvider>
					<RotationEditorModal open onClose={vi.fn()} />
				</ConfirmDialogProvider>
			</ToastHost>
		</LocaleProvider>,
	);
	expect(button("Make 1. Push A next").disabled).toBe(true);
});

it("shows the current rotation after a save over one changed elsewhere", async () => {
	mocks.save.mockRejectedValueOnce(
		new ConvexError({ code: "operationConflict" }),
	);
	const { onClose } = setup();
	fireEvent.click(button("Add Legs"));
	fireEvent.click(button("Save"));
	expect(
		(
			await screen.findAllByText(
				"The rotation changed elsewhere. This is the current one.",
			)
		).length,
	).toBeGreaterThan(0);
	expect(screen.queryByText("3. Legs")).toBeNull();
	expect(onClose).not.toHaveBeenCalled();
});

it("keeps the edits after a failed save", async () => {
	mocks.save.mockRejectedValueOnce(new Error("network"));
	setup();
	fireEvent.click(button("Add Legs"));
	fireEvent.click(button("Save"));
	expect(
		(await screen.findAllByText("Couldn't save the rotation")).length,
	).toBeGreaterThan(0);
	expect(screen.getByText("3. Legs")).toBeTruthy();
	expect(button("Save").disabled).toBe(false);
});

it("asks before discarding edits, and closes a clean editor at once", async () => {
	const { onClose } = setup();
	fireEvent.click(button("Cancel"));
	expect(onClose).toHaveBeenCalledTimes(1);

	fireEvent.click(button("Add Legs"));
	fireEvent.click(button("Cancel"));
	fireEvent.click(await screen.findByRole("button", { name: "Keep editing" }));
	await waitFor(() =>
		expect(screen.queryByText("Discard changes?")).toBeNull(),
	);
	expect(onClose).toHaveBeenCalledTimes(1);
	expect(screen.getByText("3. Legs")).toBeTruthy();

	fireEvent.click(button("Cancel"));
	fireEvent.click(
		await screen.findByRole("button", { name: "Discard changes" }),
	);
	await waitFor(() => expect(onClose).toHaveBeenCalledTimes(2));
	expect(mocks.save).not.toHaveBeenCalled();
});

it("clears the rotation after confirming", async () => {
	const { onClose } = setup();
	fireEvent.click(button("Clear rotation"));
	const dialog = await screen.findByRole("alertdialog");
	fireEvent.click(
		within(dialog).getByRole("button", { name: "Clear rotation" }),
	);
	await waitFor(() => expect(onClose).toHaveBeenCalled());
	expect(mocks.save).toHaveBeenCalledWith({
		routineIds: [],
		nextIndex: 0,
		base: { routineIds: ["push", "pull"], nextIndex: 1 },
	});
});

it("starts a rotation from none", () => {
	mocks.rotation = null;
	setup();
	expect(
		screen.getByText("Add the routines you train, in order."),
	).toBeTruthy();
	expect(screen.queryByRole("button", { name: "Clear rotation" })).toBeNull();
	fireEvent.click(button("Add Pull A"));
	expect(screen.getByText("1. Pull A")).toBeTruthy();
	expect(screen.getByText("Next up")).toBeTruthy();
});

it("holds Save offline", () => {
	mocks.online = false;
	setup();
	fireEvent.click(button("Add Legs"));
	expect(button("Save").disabled).toBe(true);
	expect(screen.getByText("Connect to change the rotation.")).toBeTruthy();
});

it("keeps keyboard focus on the moved row, and names repeats by position", () => {
	mocks.rotation = { ...live, routineIds: ["push", "pull", "push"] };
	setup();
	expect(button("Remove 1. Push A")).not.toBe(button("Remove 3. Push A"));
	const down = button("Move 1. Push A down");
	down.focus();
	fireEvent.click(down);
	expect(document.activeElement).toBe(button("Move 2. Push A down"));
	// At the top Move up turns disabled; focus stays on the row.
	fireEvent.click(button("Move 2. Push A up"));
	expect(document.activeElement).toBe(button("Move 1. Push A down"));
});

it("asks before saving an emptied list, which deletes the rotation", async () => {
	const { onClose } = setup();
	fireEvent.click(button("Remove 2. Pull A"));
	fireEvent.click(button("Remove 1. Push A"));
	fireEvent.click(button("Save"));
	const dialog = await screen.findByRole("alertdialog");
	fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
	await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
	expect(mocks.save).not.toHaveBeenCalled();
	expect(onClose).not.toHaveBeenCalled();

	fireEvent.click(button("Save"));
	fireEvent.click(
		within(await screen.findByRole("alertdialog")).getByRole("button", {
			name: "Clear rotation",
		}),
	);
	await waitFor(() => expect(onClose).toHaveBeenCalled());
	expect(mocks.save).toHaveBeenCalledWith({
		routineIds: [],
		nextIndex: 0,
		base: { routineIds: ["push", "pull"], nextIndex: 1 },
	});
});

it("does not clear when the connection drops while the dialog is open", async () => {
	const { rerender } = setup();
	fireEvent.click(button("Clear rotation"));
	const dialog = await screen.findByRole("alertdialog");
	mocks.online = false;
	rerender(
		<LocaleProvider initialLocale="en">
			<ToastHost>
				<ConfirmDialogProvider>
					<RotationEditorModal open onClose={vi.fn()} />
				</ConfirmDialogProvider>
			</ToastHost>
		</LocaleProvider>,
	);
	fireEvent.click(
		within(dialog).getByRole("button", { name: "Clear rotation" }),
	);
	await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
	expect(mocks.save).not.toHaveBeenCalled();
});

it("leaves focus alone when swapping two identical neighbours", () => {
	mocks.rotation = {
		...live,
		routineIds: ["push", "push", "pull"],
		nextIndex: 2,
	};
	setup();
	const down = button("Move 1. Push A down");
	down.focus();
	fireEvent.click(down);
	expect(document.activeElement).toBe(button("Move 1. Push A down"));
	const add = button("Add Legs");
	add.focus();
	fireEvent.click(add);
	expect(document.activeElement).toBe(button("Add Legs"));
});
