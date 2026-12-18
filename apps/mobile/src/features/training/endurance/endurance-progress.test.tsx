import { shiftIsoDate } from "@foundry/core";
import { fireEvent, screen } from "@testing-library/react-native";
import { useConvexConnectionState, useMutation, useQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import type { ReactElement } from "react";
import { isoDateToLocalDayRangeMs } from "../../../dates/calendar-day";
import { renderScreen } from "../../../test-support/render-screen";
import { activityWeek } from "../activity/activity-week";
import { useActivityPages } from "../activity/use-activity-pages";
import { EnduranceGoalScreen, goalInputText } from "./endurance-goal-screen";
import { EnduranceProgress } from "./endurance-progress";
import { averageWeeklyMeters, rollingChange } from "./endurance-progress-model";

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock("expo-router", () => ({
	useRouter: () => ({ push: mockPush, back: mockBack }),
	useLocalSearchParams: () => ({}),
	Stack: Object.assign(() => null, {
		Screen: () => null,
		Toolbar: Object.assign(() => null, { Button: () => null }),
	}),
}));
jest.mock("../activity/use-activity-pages", () => ({
	useActivityPages: jest.fn(),
}));

const render = (ui: ReactElement) => renderScreen(ui);
const mockPages = jest.mocked(useActivityPages);
const mockUseQuery = jest.mocked(useQuery);
const mockUseMutation = jest.mocked(useMutation);

function mockQueries(
	goals: { running: number | null; cycling: number | null },
	efforts: unknown[] = [],
) {
	mockUseQuery.mockImplementation(((reference: unknown) => {
		const name = getFunctionName(reference as never);
		if (name === "enduranceGoals:list") return goals;
		if (name === "enduranceActivities:bestEfforts") return efforts;
		return undefined;
	}) as typeof useQuery);
}

/** A run `weeksAgo` weeks before this week, at noon on its Monday. */
function run(id: string, weeksAgo: number, meters: number, seconds: number) {
	const start = shiftIsoDate(activityWeek().start, -7 * weeksAgo);
	return {
		id,
		sport: "running" as const,
		occurredAt: isoDateToLocalDayRangeMs(start).from + 12 * 3_600_000,
		durationSeconds: seconds,
		distanceMeters: meters,
	};
}

function mockItems(items: ReturnType<typeof run>[]) {
	mockPages.mockReturnValue({
		items,
		loading: false,
		hasMore: false,
		loadMore: jest.fn(),
	});
}

beforeEach(() => {
	mockPush.mockReset();
	mockBack.mockReset();
	mockItems([]);
	mockQueries({ running: null, cycling: null });
});

describe("weekly goal on Progress", () => {
	it("shows the total and a way to set a goal when there is none", async () => {
		mockItems([run("a", 0, 14_600, 4400)]);
		await render(<EnduranceProgress sport="running" />);
		expect(screen.getByText("This week")).toBeTruthy();
		await fireEvent.press(
			screen.getByRole("button", { name: "Set a weekly goal ›" }),
		);
		expect(mockPush).toHaveBeenCalledWith({
			pathname: "/endurance-goal",
			params: { sport: "running", average: "0" },
		});
	});

	it("shows progress towards the goal and what is left", async () => {
		mockItems([run("a", 0, 14_600, 4400)]);
		mockQueries({ running: 25_000, cycling: null });
		await render(<EnduranceProgress sport="running" />);
		expect(screen.getByLabelText("14.6 of 25 km")).toBeTruthy();
		expect(screen.getByText("10.4 km to go")).toBeTruthy();
		await fireEvent.press(screen.getByRole("button", { name: "Change" }));
		expect(mockPush).toHaveBeenCalledWith(
			expect.objectContaining({ pathname: "/endurance-goal" }),
		);
	});

	it("says the goal is reached and hides it for older weeks", async () => {
		mockItems([run("a", 0, 26_000, 8000)]);
		mockQueries({ running: 25_000, cycling: null });
		await render(<EnduranceProgress sport="running" />);
		expect(screen.getByText("Goal reached")).toBeTruthy();
		await fireEvent.press(
			screen.getByRole("button", { name: "Previous week" }),
		);
		expect(screen.queryByText("Goal reached")).toBeNull();
		expect(screen.queryByText("This week")).toBeNull();
	});

	it("reads three extra weeks for the rolling line", async () => {
		await render(<EnduranceProgress sport="running" />);
		const first = activityWeek(shiftIsoDate(activityWeek().start, -98));
		expect(mockPages).toHaveBeenLastCalledWith(
			expect.objectContaining({ sport: "running", from: first.from }),
			true,
		);
	});
});

describe("4-week pace line", () => {
	it("explains the missing line with fewer than two weeks of runs", async () => {
		mockItems([run("a", 0, 5000, 1500)]);
		await render(<EnduranceProgress sport="running" />);
		expect(screen.getByText("Pace over 4 weeks")).toBeTruthy();
		expect(
			screen.getByText(
				"You'll see a line here once you've run in at least two weeks.",
			),
		).toBeTruthy();
	});

	it("draws the latest rolling pace from totals", async () => {
		mockItems([run("a", 0, 5000, 1500), run("b", 2, 5000, 1300)]);
		await render(<EnduranceProgress sport="running" />);
		// This week's window: 2800 s over 10 km.
		expect(screen.getByText("4:40 /km")).toBeTruthy();
		expect(screen.getByLabelText("From 4:20 /km to 4:40 /km")).toBeTruthy();
		expect(
			screen.getByText("▼ 20 s per km slower than 2 weeks ago"),
		).toBeTruthy();
	});

	it("uses speed for rides", async () => {
		await render(<EnduranceProgress sport="cycling" />);
		expect(screen.getByText("Speed over 4 weeks")).toBeTruthy();
	});
});

describe("best efforts on Progress", () => {
	it("lists the sport's best efforts and opens one", async () => {
		mockQueries({ running: null, cycling: null }, [
			{
				kind: "fastest5k",
				id: "a",
				occurredAt: run("a", 1, 0, 0).occurredAt,
				distanceMeters: 6400,
				durationSeconds: 1933,
			},
			{
				kind: "longestRide",
				id: "r",
				occurredAt: 0,
				distanceMeters: 64_200,
				durationSeconds: 8466,
			},
		]);
		await render(<EnduranceProgress sport="running" />);
		expect(screen.getByText("Best efforts")).toBeTruthy();
		expect(screen.getByText("Fastest run of 5 km or more")).toBeTruthy();
		expect(screen.getByText("5:02 /km")).toBeTruthy();
		expect(screen.queryByText("Longest ride")).toBeNull();
		await fireEvent.press(screen.getByText("Fastest run of 5 km or more"));
		expect(mockPush).toHaveBeenCalledWith({
			pathname: "/endurance/[id]",
			params: { id: "a" },
		});
	});

	it("hides the card without a qualifying best effort", async () => {
		await render(<EnduranceProgress sport="running" />);
		expect(screen.queryByText("Best efforts")).toBeNull();
	});
});

describe("weekly goal sheet", () => {
	it("keeps whole kilometres and rounds decimals down on entry", () => {
		expect(goalInputText("25,9")).toBe("25");
		expect(goalInputText("1e3")).toBe("13");
		expect(goalInputText("12345")).toBe("1234");
	});

	it("saves whole kilometres as metres and goes back", async () => {
		const set = jest.fn().mockResolvedValue(null);
		mockUseMutation.mockImplementation(((reference: unknown) =>
			getFunctionName(reference as never) === "enduranceGoals:set"
				? set
				: jest.fn()) as unknown as typeof useMutation);
		await render(
			<EnduranceGoalScreen sport="running" averageMeters={24_700} />,
		);
		expect(
			screen.getByText(
				"Over the last 4 weeks you ran 24.7 km a week on average.",
			),
		).toBeTruthy();
		const input = screen.getByLabelText("Weekly goal in kilometres");
		await fireEvent.changeText(input, "1001");
		await fireEvent(input, "submitEditing");
		expect(set).not.toHaveBeenCalled();
		await fireEvent.changeText(input, "25.7");
		await fireEvent(input, "submitEditing");
		expect(set).toHaveBeenCalledWith({
			sport: "running",
			weeklyDistanceMeters: 25_000,
		});
		expect(mockBack).toHaveBeenCalled();
	});

	it("removes an existing goal and refuses to write offline", async () => {
		const remove = jest.fn().mockResolvedValue(null);
		mockUseMutation.mockImplementation(((reference: unknown) =>
			getFunctionName(reference as never) === "enduranceGoals:remove"
				? remove
				: jest.fn()) as unknown as typeof useMutation);
		mockQueries({ running: null, cycling: 100_000 });
		await render(<EnduranceGoalScreen sport="cycling" />);
		expect(screen.getByLabelText("Weekly goal in kilometres").props.value).toBe(
			"100",
		);
		await fireEvent.press(screen.getByText("Remove goal"));
		expect(remove).toHaveBeenCalledWith({ sport: "cycling" });

		jest.mocked(useConvexConnectionState).mockReturnValue({
			isWebSocketConnected: false,
		} as ReturnType<typeof useConvexConnectionState>);
		remove.mockClear();
		await render(<EnduranceGoalScreen sport="cycling" />);
		expect(
			screen.getByText("You're offline. Connect to save the goal."),
		).toBeTruthy();
		await fireEvent.press(screen.getByText("Remove goal"));
		expect(remove).not.toHaveBeenCalled();
	});
});

describe("progress model", () => {
	it("compares the newest rolling point with the oldest", () => {
		expect(rollingChange([300, null, 283], "running")).toEqual({
			faster: true,
			amount: 17,
			weeks: 2,
		});
		expect(rollingChange([25, 27.34], "cycling")).toEqual({
			faster: true,
			amount: 2.3,
			weeks: 1,
		});
		expect(rollingChange([null, 300], "running")).toBeNull();
		expect(rollingChange([300, 300.2], "running")).toBeNull();
	});

	it("averages weekly distance", () => {
		expect(averageWeeklyMeters([])).toBe(0);
		expect(
			averageWeeklyMeters([{ distanceMeters: 20_000 }, { distanceMeters: 0 }]),
		).toBe(10_000);
	});
});
