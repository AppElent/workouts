import {
	type LoadUnit,
	type PerformedSet,
	type StrengthReferenceSource,
	sessionEstimates,
	toKg,
} from "@foundry/core";

type OneRepMaxRow = {
	date: number;
	value: number;
	unit: LoadUnit;
	source: StrengthReferenceSource;
};

type HistorySet = PerformedSet & {
	sessionId: string;
	sessionDate: number;
	sessionStatus?: "active" | "completed" | "cancelled";
};

/** One point on an exercise's 1RM chart: a record, a session's best estimate, or both. */
export type ExerciseTrendPoint = {
	date: number;
	/** The One-rep Max record in kg (APP-2068: a pound record shows in kilos). */
	record?: number;
	source?: StrengthReferenceSource;
	/** The session's best estimated 1RM in kg, as the overview's top lifts draw it. */
	session?: number;
};

/**
 * The points of an exercise's 1RM chart on one time axis: its records, and
 * the best Epley estimate of each completed session (APP-2068), so a session
 * that improved multi-rep sets shows even without a new record. Like the
 * overview, active and cancelled sessions do not count. A record and a
 * session at the same instant share one point, so the tooltip shows both.
 */
export function exerciseTrend(
	records: readonly OneRepMaxRow[],
	history: readonly HistorySet[],
	exercise: Parameters<typeof sessionEstimates>[1],
): ExerciseTrendPoint[] {
	const points = new Map<number, ExerciseTrendPoint>();
	const at = (date: number) => {
		const point = points.get(date) ?? { date };
		points.set(date, point);
		return point;
	};
	for (const r of records) {
		const record = Math.round(toKg(r.value, r.unit) * 10) / 10;
		const point = at(r.date);
		if (point.record === undefined || record > point.record) {
			point.record = record;
			point.source = r.source;
		}
	}
	const completed = history.filter((set) => set.sessionStatus === "completed");
	for (const s of sessionEstimates(completed, exercise))
		at(s.date).session = Math.max(at(s.date).session ?? 0, s.valueKg);
	return [...points.values()].sort((a, b) => a.date - b.date);
}
