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
