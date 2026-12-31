import { fireEvent, screen } from "@testing-library/react-native";
import { useQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import { renderScreen } from "../../../test-support/render-screen";
import { linkTilesFit, ProgressScreen } from "./progress-screen";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
// React Native's Jest setup reports fontScale 2, an accessibility size.
let mockLargeText = true;
jest.mock("../../../ui/use-large-text", () => ({
	useLargeText: () => mockLargeText,
}));

const BENCH = "shipped:exercise:barbell-bench-press";
const SQUAT = "shipped:exercise:barbell-back-squat";

const empty = {
	hasStrength: false,
	hasEndurance: false,
	muscleGroups: [],
	topLifts: [],
	records: [],
	bodyWeight: { latest: null, points: [] },
};

function mockOverview(overview: unknown) {
	const args: unknown[] = [];
	jest.mocked(useQuery).mockImplementation(((reference: never, a: never) => {
		if (getFunctionName(reference) !== "progress:overview") return undefined;
		args.push(a);
		return overview;
	}) as never);
	return args;
}

beforeEach(() => {
	mockPush.mockClear();
	mockLargeText = true;
});

it("shows one empty state with Start for an account with nothing logged (APP-1222)", async () => {
	const args = mockOverview(empty);
	await renderScreen(<ProgressScreen />);
	expect(args[0]).toEqual({
		today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
		timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
		utcOffsetMinutes: expect.any(Number),
	});
	expect(screen.getByTestId("progress-empty")).toBeTruthy();
	expect(screen.queryByText("Recent records")).toBeNull();
	fireEvent.press(screen.getByText("Start activity"));
	expect(mockPush).toHaveBeenCalledWith("/start-activity");
});

it("shows muscle groups, lifts, records, weight and links (APP-1222)", async () => {
	mockOverview({
		hasStrength: true,
		hasEndurance: false,
		muscleGroups: [{ group: "chest", sets: 12, average: 10.5 }],
		topLifts: [
			{
				exerciseId: BENCH,
				sets: 9,
				points: [
					{ date: Date.parse("2026-11-04T12:00:00Z"), valueKg: 100 },
					{ date: Date.parse("2026-11-18T12:00:00Z"), valueKg: 102.5 },
				],
			},
		],
		records: [
			{
				exerciseId: SQUAT,
				kind: "measured",
				date: Date.parse("2026-11-18T12:00:00Z"),
				valueKg: 140,
				weight: 140,
				reps: 1,
				unit: "kg",
			},
		],
		bodyWeight: {
			latest: {
				date: Date.parse("2026-11-18T12:00:00Z"),
				weight: 81.1,
				unit: "kg",
			},
			points: [
				{ date: Date.parse("2026-11-01T12:00:00Z"), weight: 82.4, unit: "kg" },
				{ date: Date.parse("2026-11-18T12:00:00Z"), weight: 81.1, unit: "kg" },
			],
		},
	});
	await renderScreen(<ProgressScreen />);
	expect(screen.queryByTestId("progress-empty")).toBeNull();
	expect(screen.getByText("Barbell Bench Press")).toBeTruthy();
	expect(screen.getByText("Barbell Back Squat")).toBeTruthy();
	expect(screen.getByText("Recent records")).toBeTruthy();
	expect(screen.getByText("Running")).toBeTruthy();
	fireEvent.press(screen.getByText("Barbell Bench Press"));
	expect(mockPush).toHaveBeenCalledWith({
		pathname: "/exercise/[id]",
		params: { id: BENCH },
	});
});

it("keeps All exercises reachable for an account with only a weigh-in (APP-1222)", async () => {
	const date = Date.parse("2026-12-01T08:00:00Z");
	mockOverview({
		...empty,
		bodyWeight: {
			latest: { date, weight: 80, unit: "kg" },
			points: [{ date, weight: 80, unit: "kg" }],
		},
	});
	await renderScreen(<ProgressScreen />);
	expect(screen.queryByTestId("progress-empty")).toBeNull();
	fireEvent.press(screen.getByText("All exercises ›"));
	expect(mockPush).toHaveBeenCalledWith("/progress/exercises");
});

it("describes the span the weigh-ins really cover (APP-2068)", async () => {
	const first = Date.parse("2026-12-01T08:00:00Z");
	const last = Date.parse("2026-12-04T08:00:00Z");
	mockOverview({
		...empty,
		bodyWeight: {
			latest: { date: last, weight: 81.9, unit: "kg" },
			points: [
				{ date: first, weight: 82.4, unit: "kg" },
				{ date: last, weight: 81.9, unit: "kg" },
			],
		},
	});
	await renderScreen(<ProgressScreen />);
	expect(screen.getByText("▼ 0.5 kg in 3 days")).toBeTruthy();
	expect(screen.queryByText(/6 weeks/)).toBeNull();
});

it("fits a link tile only when its label keeps its natural size (APP-2278)", () => {
	// 320 pt window less 20 pt padding each side: three 88 pt tiles, 68 pt for a label.
	expect(linkTilesFit(280, [60, 68, 52])).toBe(true);
	expect(linkTilesFit(280, [60, 69, 52])).toBe(false);
	expect(linkTilesFit(335, [60, 80, 52])).toBe(true);
});

it("turns the links into a list when a label does not fit, without shrinking it (APP-2278)", async () => {
	mockOverview({
		...empty,
		hasStrength: true,
		muscleGroups: [{ group: "chest", sets: 12, average: 10.5 }],
	});
	mockLargeText = false;
	await renderScreen(<ProgressScreen />);
	const label = screen.getByRole("button", { name: "Running" });
	expect(screen.getByTestId("progress-links")).toHaveStyle({
		flexDirection: "row",
	});
	await fireEvent(screen.getByTestId("progress-links"), "layout", {
		nativeEvent: { layout: { width: 280, height: 60 } },
	});
	for (const [sport, width] of [
		["body", 60],
		["running", 90],
		["cycling", 52],
	] as const) {
		await fireEvent(
			screen.getByTestId(`progress-link-measure-${sport}`, {
				includeHiddenElements: true,
			}),
			"layout",
			{ nativeEvent: { layout: { width, height: 20 } } },
		);
	}
	expect(screen.getByTestId("progress-links")).not.toHaveStyle({
		flexDirection: "row",
	});
	expect(label).toBeTruthy();
	expect(
		screen
			.getAllByText("Running")
			.every((text) => text.props.adjustsFontSizeToFit !== true),
	).toBe(true);
});

it("gives the muscle-group values one column width so the bars line up (APP-2278)", async () => {
	mockOverview({
		...empty,
		hasStrength: true,
		muscleGroups: [
			{ group: "chest", sets: 1, average: 1 },
			{ group: "back", sets: 12, average: 0.5 },
		],
	});
	mockLargeText = false;
	await renderScreen(<ProgressScreen />);
	for (const [group, width] of [
		["chest", 40],
		["back", 52],
	] as const) {
		await fireEvent(screen.getByTestId(`muscle-value-${group}`), "layout", {
			nativeEvent: { layout: { width, height: 30 } },
		});
	}
	expect(screen.getByTestId("muscle-value-chest")).toHaveStyle({
		minWidth: 52,
	});
	expect(screen.getByTestId("muscle-value-back")).toHaveStyle({ minWidth: 52 });
});
