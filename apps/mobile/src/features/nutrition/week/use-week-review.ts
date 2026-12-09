import {
	type IsoDate,
	isRealIsoDate,
	shiftIsoDate,
	weekStartMonday,
} from "@foundry/core";
import { useState } from "react";
import { api } from "../../../convex/api";
import { useQuery } from "../../../convex/query-cache";
import { useStalledOffline } from "../../../convex/stalled-offline";
import { todayIsoDate } from "../../../dates/calendar-day";
import type { WeeklyReviewDay } from "./weekly-review";

/** The chosen week's acknowledged account data. */
export function useWeekReview(startDate: string | undefined) {
	const [today] = useState(() => todayIsoDate());
	const current = weekStartMonday(today);
	const requested =
		startDate && isRealIsoDate(startDate)
			? weekStartMonday(startDate)
			: current;
	const [week, setWeek] = useState<IsoDate>(
		[requested, current].sort()[0] ?? current,
	);
	const result = useQuery(api.nutritionReview.week, {
		startDate: week,
		today,
	});
	const stalledOffline = useStalledOffline(result === undefined);
	const days: readonly WeeklyReviewDay[] | undefined = result?.days;
	// Only an empty week reads the week before it, for its averages.
	const empty = days?.every((day) => day.entryCount === 0) ?? false;
	const previous = useQuery(
		api.nutritionReview.week,
		empty ? { startDate: shiftIsoDate(week, -7), today } : "skip",
	);
	const previousDays: readonly WeeklyReviewDay[] | undefined = previous?.days;
	// Offline after a cached empty week, the week before never arrives: say so
	// instead of leaving its block as a skeleton (APP-1341).
	const previousStalledOffline = useStalledOffline(
		empty && previous === undefined,
	);
	return {
		today,
		week,
		setWeek: (next: IsoDate) => setWeek(next > current ? current : next),
		days,
		previousDays,
		previousStalledOffline,
		stalledOffline,
	};
}
