import type { ActivitySummary } from "@foundry/core";
import { fireEvent, screen, within } from "@testing-library/react-native";
import { useQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import type { ReactElement } from "react";
import { Text } from "react-native";
import { useActiveSession } from "../../../data/session-data";
import { LocaleProvider } from "../../../i18n";
import { renderScreen } from "../../../test-support/render-screen";
import { renderThemed } from "../../../test-support/render-themed";
import * as textSize from "../../../ui/use-large-text";
import { activityWeek } from "../activity/activity-week";
import { useActivityPages } from "../activity/use-activity-pages";
import { NextUpCard } from "../rotation/next-up-card";
import { HomeScreen, weekDelta } from "./home-screen";

const mockPush = jest.fn();
const mockNavigate = jest.fn();
jest.mock("expo-router", () => ({
	useRouter: () => ({ push: mockPush, navigate: mockNavigate }),
}));
jest.mock("../activity/use-activity-pages", () => ({
	useActivityPages: jest.fn(),
}));
jest.mock("../../../data/session-data", () => ({
	useActiveSession: jest.fn(),
}));
// Next up has its own tests (rotation/next-up-card.test.tsx).
jest.mock("../rotation/next-up-card", () => ({
	NextUpCard: jest.fn(() => null),
}));

const render = (ui: ReactElement) =>
	renderThemed(ui, { wrapper: LocaleProvider });

const mockPages = jest.mocked(useActivityPages);
const mockActive = jest.mocked(useActiveSession);

const run: ActivitySummary = {
	id: "run-1",
	sport: "running",
	occurredAt: Date.now(),
	durationSeconds: 1800,
	distanceMeters: 6000,
};
const lift: ActivitySummary = {
	id: "lift-1",
	sport: "strength",
	occurredAt: Date.now(),
	title: "Push A",
	durationSeconds: 3600,
	setCount: 18,
	volumeKg: 8240,
};

/** Answer Recent (by `limit`) and each week card by the range it asks for. */
function pages(
	recent: ActivitySummary[],
	thisWeek = recent,
	lastWeek: ActivitySummary[] = [],
) {
	const current = activityWeek();
	const weekMs = 7 * 24 * 60 * 60 * 1000;
	mockPages.mockImplementation((options = {}, automatic = false) => {
		let items: ActivitySummary[] = [];
		if (options.limit !== undefined) items = recent;
		else if (!automatic || options.work)
			throw new Error(`week card asked ${JSON.stringify(options)}`);
		else if (options.from === current.from && options.to === current.to)
			items = thisWeek;
		else if (
			options.to === current.from &&
			Math.abs(current.from - (options.from ?? 0) - weekMs) <= 60 * 60 * 1000
		)
			items = lastWeek;
		else throw new Error(`unexpected range ${JSON.stringify(options)}`);
		return { items, loading: false, hasMore: false, loadMore: jest.fn() };
	});
}

type Node = { children?: (Node | string)[] | null } | Node[] | string | null;
/** Every text in the rendered tree, in reading order. */
function textsInOrder(node: Node): string[] {
	if (node === null) return [];
	if (typeof node === "string") return [node];
	if (Array.isArray(node)) return node.flatMap(textsInOrder);
	return (node.children ?? []).flatMap(textsInOrder);
}

beforeEach(() => {
	mockPush.mockReset();
	mockNavigate.mockReset();
	mockActive.mockReturnValue(null);
});

it("gives a new account one Start action and a routine, no zero tiles", async () => {
	pages([]);
	await render(<HomeScreen />);
	expect(
		screen.getAllByRole("button", { name: "Start activity" }),
	).toHaveLength(1);
	expect(screen.queryByTestId("home-week")).toBeNull();
	expect(screen.queryByText(/0:00|0 min/)).toBeNull();
	expect(screen.queryByText("Log run")).toBeNull();
	expect(screen.queryByText("Log ride")).toBeNull();
	expect(screen.getByText("No activities yet")).toBeTruthy();
	await fireEvent.press(
		screen.getByRole("button", { name: "Pick a routine ›" }),
	);
	expect(mockNavigate).toHaveBeenCalledWith("/train");
});

it("puts the active session first, then this week, then recent activities", async () => {
	mockActive.mockReturnValue({
		_id: "session-1",
		name: "Pull B",
	} as unknown as ReturnType<typeof useActiveSession>);
	pages([lift, run]);
	await render(<HomeScreen />);
	const texts = textsInOrder(screen.toJSON() as Node);
	const positions = ["Pull B", "This week", "Recent activities"].map((text) =>
		texts.indexOf(text),
	);
	expect(positions).not.toContain(-1);
	expect([...positions].sort((a, b) => a - b)).toEqual(positions);
	expect(screen.queryByRole("button", { name: "Start activity" })).toBeNull();
	await fireEvent.press(screen.getByRole("button", { name: "Resume" }));
	expect(mockPush).toHaveBeenCalledWith({
		pathname: "/session",
		params: { id: "session-1" },
	});
});

it.each([
	[false, ["Next up", "This week"]],
	[true, ["This week", "Next up"]],
] as const)(
	"orders idle Home with large text set to %s",
	async (large, order) => {
		const size = jest.spyOn(textSize, "useLargeText").mockReturnValue(large);
		jest.mocked(NextUpCard).mockReturnValue(<Text>Next up</Text>);
		try {
			pages([lift, run]);
			await render(<HomeScreen />);
			const texts = textsInOrder(screen.toJSON() as Node);
			const cards = ["Start activity", ...order, "Recent activities"];
			expect(texts.filter((text) => cards.includes(text))).toEqual(cards);
		} finally {
			size.mockRestore();
			jest.mocked(NextUpCard).mockReturnValue(null);
		}
	},
);

it("compares this week with last week", async () => {
	pages([lift, run], [lift, run], [run]);
	await render(<HomeScreen />);
	const week = screen.getByTestId("home-week");
	expect(
		within(week).getByText("2 activities · 1 h 30 min · 6 km"),
	).toBeTruthy();
	expect(within(week).getByText("▲ 1 h more than last week")).toBeTruthy();
	await fireEvent.press(week);
	expect(mockPush).toHaveBeenCalledWith("/activity-history");
});

it("says what is missing in an empty week of an active account", async () => {
	pages([run], [], [run]);
	await render(<HomeScreen />);
	const week = screen.getByTestId("home-week");
	expect(within(week).getByText("No activities this week yet")).toBeTruthy();
	expect(within(week).getByText("▼ 30 min less than last week")).toBeTruthy();
	expect(week.props.accessibilityLabel).toBe(
		"This week. No activities this week yet Start a strength session or log a run or ride.. ▼ 30 min less than last week",
	);
});

it("words the week delta neutrally and absolutely", () => {
	const copy = {
		weekUp: "▲ {value} more",
		weekDown: "▼ {value} less",
		weekSame: "= same",
	};
	const units = { hour: "h", minute: "min", second: "s" } as never;
	expect(weekDelta(0, 0, copy, units)).toBeNull();
	expect(weekDelta(3600, 3620, copy, units)).toBe("= same");
	expect(weekDelta(1800, 3600, copy, units)).toMatch(/^▼ .*30.* less$/);
	// A short first session still counts as more, not the same.
	expect(weekDelta(45, 0, copy, units)).toBe("▲ 45 s more");
});

it("offers today's weigh-in on the week card only while it is missing (APP-1221)", async () => {
	pages([run]);
	mockActive.mockReturnValue(null);
	const checkIn = (weighedInToday: boolean) =>
		jest.mocked(useQuery).mockImplementation(((reference: never) =>
			getFunctionName(reference) === "energyBalance:checkIn"
				? {
						estimate: {
							status: "notEnoughData",
							from: "2026-12-11",
							to: "2026-12-31",
							completeDays: 2,
							weighInDays: 1,
							missing: { completeDays: 8, weighIns: 3 },
						},
						goalRate: 0,
						weighedInToday,
						effectiveFrom: "2027-01-04",
						currentTarget: null,
						applied: false,
					}
				: []) as never);
	checkIn(false);
	await renderScreen(<HomeScreen />);
	expect(screen.getByTestId("home-weigh-in")).toBeTruthy();
	// Not ready: Home leaves the check-in card out.
	expect(screen.queryByTestId("check-in")).toBeNull();
	checkIn(true);
	await renderScreen(<HomeScreen />);
	expect(screen.queryByTestId("home-weigh-in")).toBeNull();
	// An account without Activities has no week card, but still weighs in.
	pages([]);
	checkIn(false);
	await renderScreen(<HomeScreen />);
	expect(screen.queryByTestId("home-week")).toBeNull();
	expect(screen.getByTestId("home-weigh-in")).toBeTruthy();
});

it("identifies a WOD independently of its title and opens the session summary", async () => {
	pages([
		{ ...lift, hasWodResult: true },
		{ ...lift, id: "other", title: "WOD prep" },
	]);
	await renderScreen(<HomeScreen />);
	const row = screen.getByTestId("activity-row-wod");
	expect(row.props.accessibilityLabel).toContain("Push A, WOD,");
	expect(
		screen.getByTestId("activity-row-strength").props.accessibilityLabel,
	).toContain("WOD prep, Strength session,");
	await fireEvent.press(row);
	expect(mockPush).toHaveBeenCalledWith({
		pathname: "/summary",
		params: { id: lift.id },
	});
});
