import { screen } from "@testing-library/react-native";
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
		if (getFunctionName(reference) !== "bodyMetrics:list") return [];
		args.push(a);
		return [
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
