import {
	type ActivitySummary,
	enduranceTotals,
	shiftIsoDate,
	weekStartMonday,
} from "@foundry/core";
import {
	isoDateToLocalDayRangeMs,
	todayIsoDate,
} from "../../../dates/calendar-day";

export function activityWeek(date = todayIsoDate()) {
	const start = weekStartMonday(date);
	return {
		start,
		from: isoDateToLocalDayRangeMs(start).from,
		to: isoDateToLocalDayRangeMs(shiftIsoDate(start, 7)).from,
	};
}

/** `count` weeks of totals, oldest first, ending with the week of `current`. */
export function activityWeeks(
	items: readonly ActivitySummary[],
	current: string,
	count = 12,
) {
	return Array.from({ length: count }, (_, index) => {
		const week = activityWeek(shiftIsoDate(current, (index - (count - 1)) * 7));
		return {
			...week,
			...enduranceTotals(
				items.filter(
					(item) => item.occurredAt >= week.from && item.occurredAt < week.to,
				),
			),
		};
	});
}
