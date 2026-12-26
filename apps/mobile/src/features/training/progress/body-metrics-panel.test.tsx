import { fireEvent, screen } from "@testing-library/react-native";
import { useQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import { renderScreen } from "../../../test-support/render-screen";
import { BodyMetricsPanel } from "./body-metrics-panel";

jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn() }) }));

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.now();

it("labels Health weights and uses only counted ones (APP-1812)", async () => {
	const args: unknown[] = [];
	jest.mocked(useQuery).mockImplementation(((reference: never, a: never) => {
		const name = getFunctionName(reference);
		if (name === "bodyMetrics:latestBodyFat") return 17;
		args.push(a);
		const page = [
			{
				_id: "h2",
				date: NOW,
				weight: 81.1,
				unit: "kg",
				source: "appleHealth",
			},
			{
				_id: "h1",
				date: NOW - DAY,
				weight: 99.9,
				unit: "kg",
				source: "appleHealth",
				weightNotCounted: true,
			},
			{
				_id: "m1",
				date: NOW - DAY + 1000,
				weight: 82.4,
				bodyFatPct: 17,
				unit: "kg",
			},
		];
		return name === "bodyMetrics:history" ? { page, isDone: true } : page;
	}) as never);
	await renderScreen(<BodyMetricsPanel />);
	expect(args[0]).toEqual({ utcOffsetMinutes: expect.any(Number) });
	expect(screen.getAllByText(/ · Apple Health$/)).toHaveLength(1);
	expect(
		screen.getByText(
			/ · Apple Health · not counted, your own entry comes first$/,
		),
	).toBeTruthy();
	// The latest card: the counted Health weight, and body fat from the hand-logged row.
	// Card and history row show 81.1; the outranked 99.9 is in the history only.
	expect(screen.getAllByText(/^81\.1\s*kg$/)).toHaveLength(2);
	expect(screen.getByText(/^17\s*%$/)).toBeTruthy();
	expect(screen.getAllByText(/^99\.9\s*kg$/)).toHaveLength(1);
});

it("moves to older measurements and back without changing the latest weight", async () => {
	const recent = {
		_id: "a",
		date: NOW,
		weight: 81,
		unit: "kg",
		notes: "Recent",
	};
	const earlier = {
		_id: "b",
		date: NOW - DAY,
		weight: 78,
		unit: "kg",
		notes: "Earlier",
	};
	jest.mocked(useQuery).mockImplementation(((
		ref: never,
		args: { cursor: string | null },
	) => {
		if (getFunctionName(ref) === "bodyMetrics:weights") return [recent];
		if (getFunctionName(ref) === "bodyMetrics:latestBodyFat") return 18;
		return args.cursor === "next"
			? { page: [earlier], isDone: true }
			: { page: [recent], continueCursor: "next", isDone: false };
	}) as never);
	await renderScreen(<BodyMetricsPanel />);
	await fireEvent.press(screen.getByText("Older entries"));
	expect(screen.getByText(/^18\s*%$/)).toBeTruthy();
	expect(screen.getByText(/Earlier/)).toBeTruthy();
	expect(screen.getByText(/^81\s*kg$/)).toBeTruthy();
	expect(screen.queryByText("Older entries")).toBeNull();
	await fireEvent.press(screen.getByText("Newer entries"));
	expect(screen.getByText(/^18\s*%$/)).toBeTruthy();
	expect(screen.getByText(/Recent/)).toBeTruthy();
	expect(screen.queryByText(/Earlier/)).toBeNull();
});
