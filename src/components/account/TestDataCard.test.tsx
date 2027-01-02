import {
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { type FunctionReference, getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import { beforeEach, expect, it, vi } from "vitest";
import { ConfirmDialogProvider } from "#/components/ui/confirm-dialog";
import { ToastHost } from "#/components/ui/toast";
import { LocaleProvider } from "#/lib/i18n";
import { TestDataCard } from "./TestDataCard";

const mocks = vi.hoisted(() => ({
	available: true as boolean | undefined,
	online: true,
	load: vi.fn(),
	clear: vi.fn(),
}));

vi.mock("convex/react", () => ({
	useQuery: () =>
		mocks.available === undefined ? undefined : { available: mocks.available },
	useMutation: (ref: FunctionReference<"mutation">) =>
		getFunctionName(ref) === "testData:load" ? mocks.load : mocks.clear,
	useConvexConnectionState: () => ({ isWebSocketConnected: mocks.online }),
}));
vi.mock("@clerk/react", () => ({ useAuth: () => ({ userId: "user_1" }) }));

beforeEach(() => {
	mocks.available = true;
	mocks.online = true;
	mocks.load.mockReset().mockResolvedValue(null);
	mocks.clear.mockReset().mockResolvedValue(null);
});

const setup = () =>
	render(
		<LocaleProvider initialLocale="en">
			<ToastHost>
				<ConfirmDialogProvider>
					<TestDataCard />
				</ConfirmDialogProvider>
			</ToastHost>
		</LocaleProvider>,
	);
const dialog = () => within(screen.getByRole("alertdialog"));
const notifications = () =>
	within(screen.getByRole("region", { name: "Notifications" }));

it("shows nothing to an account that is not allowed, or while loading", () => {
	for (const available of [false, undefined]) {
		mocks.available = available;
		const view = setup();
		expect(screen.queryByRole("region", { name: "Test data" })).toBeNull();
		view.unmount();
	}
});

it("loads test data after confirming, promising the other data stays", async () => {
	setup();
	fireEvent.click(screen.getByRole("button", { name: "Load test data" }));
	expect(dialog().getByText(/Your other data stays/)).toBeTruthy();
	fireEvent.click(dialog().getByRole("button", { name: "Load" }));
	await notifications().findByText("Test data loaded");
	expect(mocks.load).toHaveBeenCalledWith({
		today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
		expectedSubject: "user_1",
	});
	expect(mocks.clear).not.toHaveBeenCalled();
});

it("clears test data after confirming and changes nothing when cancelled", async () => {
	setup();
	fireEvent.click(screen.getByRole("button", { name: "Clear test data" }));
	fireEvent.click(dialog().getByRole("button", { name: "Cancel" }));
	await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
	expect(mocks.clear).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole("button", { name: "Clear test data" }));
	fireEvent.click(
		within(await screen.findByRole("alertdialog")).getByRole("button", {
			name: "Clear",
		}),
	);
	await notifications().findByText("Test data cleared");
	expect(mocks.clear).toHaveBeenCalledWith({ expectedSubject: "user_1" });
});

it("shows the error when the server refuses", async () => {
	mocks.load.mockRejectedValue(new ConvexError({ code: "failed" }));
	setup();
	fireEvent.click(screen.getByRole("button", { name: "Load test data" }));
	fireEvent.click(dialog().getByRole("button", { name: "Load" }));
	await notifications().findByText("That didn't work. Try again.");
});

it("disables both actions offline", () => {
	mocks.online = false;
	setup();
	expect(screen.getByRole("status").textContent).toBe(
		"Connect to change test data.",
	);
	for (const name of ["Load test data", "Clear test data"])
		expect(
			screen.getByRole<HTMLButtonElement>("button", { name }).disabled,
		).toBe(true);
});
