import { isoDateAt } from "./calendar";

/** Where a record came from. Absent means the user logged it by hand. */
export type RecordSource = "appleHealth";

type WeighIn = {
	date: number;
	weight?: number | undefined;
	source?: RecordSource | undefined;
};

/**
 * The manual-over-Health weight rule (ADR 0019): on a local day with a
 * hand-logged weight, a Health weight that day does not count. A manual row
 * with only body fat or measurements does not hide it. Both rows stay; the
 * hidden one is marked so readers can say why it is not counted.
 */
export function markUncountedWeights<T extends WeighIn>(
	rows: readonly T[],
	utcOffsetMinutes: number,
): (T & { weightNotCounted?: true })[] {
	const manualDays = new Set(
		rows
			.filter((row) => row.source === undefined && row.weight !== undefined)
			.map((row) => isoDateAt(row.date, utcOffsetMinutes)),
	);
	return rows.map((row) =>
		row.source !== undefined &&
		row.weight !== undefined &&
		manualDays.has(isoDateAt(row.date, utcOffsetMinutes))
			? { ...row, weightNotCounted: true as const }
			: row,
	);
}

/** Whether a row's weight counts toward Body, the trend and the latest weight. */
export function countsAsWeight(row: {
	weight?: number | undefined;
	weightNotCounted?: true | undefined;
}): row is { weight: number } {
	return row.weight !== undefined && row.weightNotCounted !== true;
}

const DAY_MS = 86_400_000;

/**
 * The span a weight trend really covers, for its wording (APP-2068): local
 * calendar days under two weeks, else whole weeks rounded down, so 41 days
 * is 5 weeks and only 42 or more says "6 weeks". Two weigh-ins on one local
 * day are 0 days, which the cards word as "within a day". Each date uses its
 * own UTC offset, so a DST change between them does not shift a day.
 */
export function weightTrendSpan(
	firstDate: number,
	lastDate: number,
	utcOffsetAt: (instant: number) => number,
): { unit: "days" | "weeks"; count: number } {
	const days = Math.round(
		(Date.parse(isoDateAt(lastDate, utcOffsetAt(lastDate))) -
			Date.parse(isoDateAt(firstDate, utcOffsetAt(firstDate)))) /
			DAY_MS,
	);
	return days < 14
		? { unit: "days", count: Math.max(0, days) }
		: { unit: "weeks", count: Math.floor(days / 7) };
}
