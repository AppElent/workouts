import { fireEvent, screen } from "@testing-library/react-native";
import { useQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import { renderScreen } from "../../../test-support/render-screen";
import { ProgressScreen } from "./progress-screen";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));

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

beforeEach(() => mockPush.mockClear());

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
