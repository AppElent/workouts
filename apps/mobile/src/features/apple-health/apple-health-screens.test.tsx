import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { useConvex } from "convex/react";
import { getFunctionName } from "convex/server";
import { router } from "expo-router";
import type { ReactElement } from "react";
import { AccountWriteProvider } from "../../data/account-write";
import {
	type HealthWeight,
	type HealthWorkout,
	readHealthWeights,
	readHealthWorkouts,
	requestAppleHealthRead,
} from "../../data/apple-health";
import { renderScreen } from "../../test-support/render-screen";
import { AppleHealthAutoImport } from "./apple-health-auto-import";
import type { ImportItem } from "./apple-health-review";
import { AppleHealthReviewScreen } from "./apple-health-review-screen";
import { AppleHealthScreen } from "./apple-health-screen";
import {
	readAppleHealthState,
	updateAppleHealthState,
} from "./apple-health-state";

jest.mock("expo-router", () => ({
	router: { push: jest.fn(), back: jest.fn() },
	// Renders the header's close button, which the review puts in `headerLeft`.
	Stack: {
		Screen: ({ options }: { options?: { headerLeft?: () => unknown } }) =>
			options?.headerLeft?.() ?? null,
	},
	usePreventRemove: jest.fn(),
}));
jest.mock("../../data/apple-health", () => ({
	appleHealthAvailable: jest.fn(() => true),
	requestAppleHealthRead: jest.fn(async () => {}),
	readHealthWorkouts: jest.fn(async () => []),
	readHealthWeights: jest.fn(async () => []),
}));

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.now();
const mockImport = jest.fn();
const mockActivities: unknown[] = [];
const mockSeen: string[] = [];

beforeEach(() => {
	jest.clearAllMocks();
	mockActivities.length = 0;
	mockSeen.length = 0;
	jest.mocked(readHealthWorkouts).mockResolvedValue([]);
	jest.mocked(readHealthWeights).mockResolvedValue([]);
	mockImport.mockReset();
	mockImport.mockImplementation(
		async (_ref: unknown, args: { items: ImportItem[] }) => ({
			saved: args.items.filter((item) => item.kind !== "skip").length,
			skipped: 0,
			failed: 0,
		}),
	);
	const convex = {
		query: jest.fn(async (ref: Parameters<typeof getFunctionName>[0]) =>
			getFunctionName(ref) === "activities:list"
				? { items: mockActivities, cursor: null, isDone: true }
				: mockSeen,
		),
		mutation: mockImport,
	};
	jest.mocked(useConvex).mockReturnValue(convex as never);
});

let accounts = 0;
async function render(ui: ReactElement) {
	const subject = `health-test-${++accounts}`;
	await renderScreen(
		<AccountWriteProvider subject={subject}>{ui}</AccountWriteProvider>,
	);
	return subject;
}

function run(uuid: string, start: number, over: Partial<HealthWorkout> = {}) {
	return {
		uuid,
		sport: "running" as const,
		start,
		end: start + 40 * 60 * 1000,
		durationSeconds: 2400,
		distanceMeters: 8000,
		sourceName: "Apple Watch",
		sourceBundleId: "com.apple.health.X",
		productType: "Watch7,1",
		...over,
	};
}

/**
 * One weight at local noon on each of the `days` days before today. Stepping
 * by calendar day, not by 24 hours, keeps every sample on its own local date
 * when the window crosses a clock change (APP-2250).
 */
function weights(days: number): HealthWeight[] {
	return Array.from({ length: days }, (_, i) => {
		const at = new Date(NOW);
		at.setHours(12, 0, 0, 0);
		at.setDate(at.getDate() - (i + 1));
		return { uuid: `w${i}`, at: at.getTime(), kg: 80 + i / 10 };
	});
}

it("explains the import while off and asks for access before the review", async () => {
	await render(<AppleHealthScreen />);
	expect(screen.getByText("What Foundry reads")).toBeTruthy();
	await fireEvent.press(screen.getByRole("button", { name: "Continue" }));
	await waitFor(() =>
		expect(router.push).toHaveBeenCalledWith("/apple-health-review"),
	);
	expect(requestAppleHealthRead).toHaveBeenCalled();
});

it("closing the review saves nothing and leaves the import off", async () => {
	jest.mocked(readHealthWorkouts).mockResolvedValue([run("a", NOW - DAY)]);
	const subject = await render(<AppleHealthReviewScreen />);
	expect(await screen.findByText(/^Running · 1 of 1$/)).toBeTruthy();
	await fireEvent.press(screen.getByRole("button", { name: "Close" }));
	expect(router.back).toHaveBeenCalled();
	expect(mockImport).not.toHaveBeenCalled();
	expect(readAppleHealthState(subject).workouts).toBe(false);
});

it("imports checked rows and unchecked ones as skips, in batches of 50", async () => {
	jest
		.mocked(readHealthWorkouts)
		.mockResolvedValue([run("keep", NOW - 2 * DAY), run("dup", NOW - 3 * DAY)]);
	jest.mocked(readHealthWeights).mockResolvedValue(weights(70));
	mockActivities.push({
		id: "x",
		sport: "running",
		occurredAt: NOW - 3 * DAY + 60_000,
		durationSeconds: 1800,
	});
	const subject = await render(<AppleHealthReviewScreen />);
	expect(
		await screen.findByText("Looks like a run you logged yourself"),
	).toBeTruthy();
	await fireEvent.press(
		screen.getByRole("button", { name: "Import 71 items" }),
	);
	await waitFor(() => expect(router.back).toHaveBeenCalled());
	const batches = mockImport.mock.calls.map(
		([, args]) => (args as { items: ImportItem[] }).items,
	);
	expect(batches.map((batch) => batch.length)).toEqual([50, 22]);
	expect(batches.flat()).toContainEqual({ kind: "skip", key: "workout:dup" });
	const state = readAppleHealthState(subject);
	expect(state).toMatchObject({ workouts: true, weight: true });
	expect(state.lastCheckAt).toBeDefined();
});

it("says how much was saved when a batch fails, and offers the rest again", async () => {
	jest.mocked(readHealthWeights).mockResolvedValue(weights(70));
	mockImport
		.mockImplementationOnce(async () => ({ saved: 50, skipped: 0, failed: 0 }))
		.mockRejectedValueOnce(new Error("offline"));
	const subject = await render(<AppleHealthReviewScreen />);
	await fireEvent.press(
		await screen.findByRole("button", { name: "Import 70 items" }),
	);
	expect(await screen.findByText("50 of 70 items saved")).toBeTruthy();
	expect(readAppleHealthState(subject).weight).toBe(false);
	await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
	await waitFor(() => expect(router.back).toHaveBeenCalled());
	const [, retried] = mockImport.mock.calls[2] ?? [];
	expect((retried as { items: ImportItem[] }).items).toHaveLength(20);
	expect(readAppleHealthState(subject).weight).toBe(true);
});

it("turns the import on when everything in Health was already imported", async () => {
	jest.mocked(readHealthWorkouts).mockResolvedValue([run("a", NOW - DAY)]);
	mockSeen.push("workout:a");
	const subject = await render(<AppleHealthReviewScreen />);
	await waitFor(() => expect(router.back).toHaveBeenCalled());
	expect(mockImport).not.toHaveBeenCalled();
	expect(readAppleHealthState(subject)).toMatchObject({
		workouts: true,
		weight: true,
		lastCheckAt: expect.any(Number),
	});
});

it("stops an automatic import when the account changes", async () => {
	jest.mocked(readHealthWorkouts).mockResolvedValue(
		Array.from({ length: 60 }, (_, i) =>
			run(`r${i}`, NOW - ((i + 1) * DAY) / 2, {
				end: NOW - ((i + 1) * DAY) / 2 + 60_000,
			}),
		),
	);
	let release: () => void = () => {};
	mockImport.mockImplementationOnce(
		(_ref: unknown, args: { items: ImportItem[] }) =>
			new Promise((resolve) => {
				release = () =>
					resolve({ saved: args.items.length, skipped: 0, failed: 0 });
			}),
	);
	const subject = `health-test-${++accounts}`;
	updateAppleHealthState(subject, (state) => ({ ...state, workouts: true }));
	const view = await renderScreen(
		<AccountWriteProvider subject={subject}>
			<AppleHealthAutoImport />
		</AccountWriteProvider>,
	);
	await waitFor(() => expect(mockImport).toHaveBeenCalledTimes(1));
	await view.unmount();
	release();
	await new Promise((resolve) => setTimeout(resolve, 0));
	expect(mockImport).toHaveBeenCalledTimes(1);
	expect(readAppleHealthState(subject).lastCheckAt).toBeUndefined();
});
