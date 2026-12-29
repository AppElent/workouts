import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { getFunctionName } from "convex/server";
import { beforeEach, expect, it, vi } from "vitest";
import { ToastHost } from "#/components/ui/toast";
import { LocaleProvider } from "#/lib/i18n";
import { NextUpCard } from "./NextUpCard";

const mocks = vi.hoisted(() => ({
	rotation: undefined as unknown,
	active: null as unknown,
	online: true,
	skip: vi.fn(),
	start: vi.fn(),
}));

vi.mock("convex/react", () => ({
	useQuery: (reference: never) =>
		getFunctionName(reference) === "rotation:get"
			? mocks.rotation
			: mocks.active,
	useMutation: () => mocks.skip,
	useConvexConnectionState: () => ({ isWebSocketConnected: mocks.online }),
}));
vi.mock("#/components/routines/useStartRoutine", () => ({
	useStartRoutine: () => ({ start: mocks.start, starting: false }),
}));

const rotation = {
	routineIds: ["push", "pull", "legs"],
	nextIndex: 1,
	next: {
		routineId: "pull",
		name: "Pull A",
		topSet: {
			exerciseName: "Deadlift",
			weight: 142.5,
			unit: "kg",
			reps: 5,
			timed: false,
			bodyweight: false,
			suggested: true,
		},
	},
};

beforeEach(() => {
	mocks.rotation = rotation;
	mocks.active = null;
	mocks.online = true;
	mocks.skip.mockReset().mockResolvedValue(2);
	mocks.start.mockReset();
});

const setup = (locale: "en" | "nl" = "en") =>
	render(
		<LocaleProvider initialLocale={locale}>
			<ToastHost>
				<NextUpCard />
			</ToastHost>
		</LocaleProvider>,
	);

it("shows the next routine, its position and its suggested top set", () => {
	setup();
	expect(screen.getByText("Next up · 2 of 3")).toBeTruthy();
	expect(screen.getByRole("heading", { name: "Pull A" })).toBeTruthy();
	expect(screen.getByText("Suggested top set")).toBeTruthy();
	expect(screen.getByText("Deadlift · 142.5 kg × 5")).toBeTruthy();
});

it("speaks Dutch", () => {
	setup("nl");
	expect(screen.getByText("Volgende · 2 van 3")).toBeTruthy();
	expect(screen.getByText("Deadlift · 142,5 kg × 5")).toBeTruthy();
	expect(screen.getByRole("button", { name: "Pull A overslaan" })).toBeTruthy();
});

it("starts the next routine", () => {
	setup();
	fireEvent.click(
		screen.getByRole("button", { name: "Start next up: Pull A" }),
	);
	expect(mocks.start).toHaveBeenCalledWith("pull");
});

it("skips from the position it showed, once for a double click", async () => {
	setup();
	const skip = screen.getByRole("button", { name: "Skip Pull A" });
	fireEvent.click(skip);
	fireEvent.click(skip);
	await waitFor(() => expect((skip as HTMLButtonElement).disabled).toBe(false));
	fireEvent.click(skip);
	expect(mocks.skip).toHaveBeenCalledTimes(1);
	expect(mocks.skip).toHaveBeenCalledWith({
		fromIndex: 1,
		routineId: "pull",
	});
});

it("lets a retry through right after a failed skip", async () => {
	mocks.skip.mockRejectedValueOnce(new Error("network"));
	setup();
	const skip = screen.getByRole("button", { name: "Skip Pull A" });
	fireEvent.click(skip);
	expect((await screen.findAllByText("Couldn't skip")).length).toBeGreaterThan(
		0,
	);
	await waitFor(() => expect((skip as HTMLButtonElement).disabled).toBe(false));
	fireEvent.click(skip);
	expect(mocks.skip).toHaveBeenCalledTimes(2);
});

it("holds Start and Skip offline", () => {
	mocks.online = false;
	setup();
	for (const name of ["Start next up: Pull A", "Skip Pull A"])
		expect(
			(screen.getByRole("button", { name }) as HTMLButtonElement).disabled,
		).toBe(true);
});

it.each([
	["without a rotation", null, null],
	["while a session is active", rotation, { _id: "s1" }],
	["while the session might be active", rotation, undefined],
])("hides %s", (_, value, active) => {
	mocks.rotation = value;
	mocks.active = active;
	const { container } = setup();
	expect(container.querySelector("section")).toBeNull();
});
