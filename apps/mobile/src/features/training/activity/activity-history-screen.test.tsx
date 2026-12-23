import { fireEvent, screen } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { LocaleProvider } from "../../../i18n";
import { renderThemed } from "../../../test-support/render-themed";
import { EnduranceProgress } from "../endurance/endurance-progress";
import { ActivityHistoryScreen } from "./activity-history-screen";
import { useActivityPages } from "./use-activity-pages";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({
	useRouter: () => ({ push: mockPush }),
	useLocalSearchParams: () => ({}),
	Stack: { Screen: () => null },
}));
jest.mock("./use-activity-pages", () => ({ useActivityPages: jest.fn() }));

const render = (ui: ReactElement) =>
	renderThemed(ui, { wrapper: LocaleProvider });

const mockPages = jest.mocked(useActivityPages);
beforeEach(() => {
	mockPush.mockReset();
	mockPages.mockReturnValue({
		items: [],
		loading: false,
		hasMore: false,
		loadMore: jest.fn(),
	});
});

it("filters the history without a Start button of its own", async () => {
	await render(<ActivityHistoryScreen />);
	await fireEvent.press(screen.getByRole("radio", { name: "Cycling" }));
	expect(mockPages).toHaveBeenLastCalledWith({ sport: "cycling", work: true });
	expect(screen.queryByRole("button", { name: "Log ride" })).toBeNull();
	expect(screen.queryByRole("button", { name: "Start activity" })).toBeNull();
});

it("reads each typed row as one sentence with its key metric", async () => {
	const occurredAt = new Date(2026, 11, 4, 18).getTime();
	mockPages.mockReturnValue({
		items: [
			{
				id: "strength-id",
				sport: "strength",
				occurredAt,
				title: "Push A",
				durationSeconds: 3480,
				setCount: 18,
				volumeKg: 8240,
				recordCount: 2,
			},
			{
				id: "run-id",
				sport: "running",
				occurredAt,
				durationSeconds: 1800,
				distanceMeters: 6000,
			},
		],
		loading: false,
		hasMore: false,
		loadMore: jest.fn(),
	});
	await render(<ActivityHistoryScreen />);
	expect(
		screen.getByRole("button", {
			name: "Push A, Strength session, 4 Dec 2026, 58 min, 8,240 kg, 18 sets, 2 records",
		}),
	).toBeTruthy();
	expect(screen.getByText("2 records")).toBeTruthy();
	expect(
		screen.getByRole("button", {
			name: "Run, 4 Dec 2026, 30 min, 6 km, 5:00 /km",
		}),
	).toBeTruthy();
});

it("opens endurance details and keeps strength summary navigation", async () => {
	mockPages.mockReturnValue({
		items: [
			{
				id: "run-id",
				sport: "running",
				occurredAt: 1,
				title: "Morning run",
				durationSeconds: 1500,
				distanceMeters: 5000,
			},
			{
				id: "strength-id",
				sport: "strength",
				occurredAt: 1,
				title: "Push day",
				durationSeconds: 1800,
			},
		],
		loading: false,
		hasMore: false,
		loadMore: jest.fn(),
	});
	await render(<ActivityHistoryScreen />);
	await fireEvent.press(screen.getByText("Morning run"));
	expect(mockPush).toHaveBeenLastCalledWith({
		pathname: "/endurance/[id]",
		params: { id: "run-id" },
	});
	await fireEvent.press(screen.getByText("Push day"));
	expect(mockPush).toHaveBeenLastCalledWith({
		pathname: "/summary",
		params: { id: "strength-id" },
	});
});

it("derives running pace from totals rather than averaging individual paces", async () => {
	const now = Date.now();
	mockPages.mockReturnValue({
		items: [
			{
				id: "a",
				sport: "running",
				occurredAt: now,
				durationSeconds: 600,
				distanceMeters: 1000,
			},
			{
				id: "b",
				sport: "running",
				occurredAt: now,
				durationSeconds: 1200,
				distanceMeters: 4000,
			},
		],
		loading: false,
		hasMore: false,
		loadMore: jest.fn(),
	});
	await render(<EnduranceProgress sport="running" />);
	expect(screen.getByText("6:00 /km")).toBeTruthy();
	expect(screen.queryByText("6:30 /km")).toBeNull();
});

it("marks the current best activity in history", async () => {
	const { useQuery } = jest.requireMock("convex/react");
	const { getFunctionName } = jest.requireActual("convex/server");
	const original = jest.mocked(useQuery).getMockImplementation();
	jest.mocked(useQuery).mockImplementation((reference: unknown) =>
		getFunctionName(reference) === "enduranceActivities:bestEfforts"
			? [
					{
						kind: "longestRide",
						id: "ride-1",
						occurredAt: 1,
						distanceMeters: 60_000,
						durationSeconds: 7200,
					},
				]
			: [],
	);
	const ride = {
		sport: "cycling" as const,
		occurredAt: 1,
		durationSeconds: 3600,
		distanceMeters: 20_000,
	};
	mockPages.mockReturnValue({
		items: [
			{ ...ride, id: "ride-1", title: "Long ride", distanceMeters: 60_000 },
			{ ...ride, id: "ride-2", title: "Short ride" },
		],
		loading: false,
		hasMore: false,
		loadMore: jest.fn(),
	});
	await render(<ActivityHistoryScreen />);
	expect(screen.getAllByText("Longest ride")).toHaveLength(1);
	jest.mocked(useQuery).mockImplementation(original);
});
