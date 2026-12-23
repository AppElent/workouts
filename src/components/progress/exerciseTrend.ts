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
 * the best Epley estimate of each session (APP-2068), so a session that
 * improved multi-rep sets shows even without a new record.
 */
export function exerciseTrend(
	records: readonly OneRepMaxRow[],
	history: readonly (PerformedSet & {
		sessionId: string;
		sessionDate: number;
	})[],
	exercise: Parameters<typeof sessionEstimates>[1],
): ExerciseTrendPoint[] {
	const points: ExerciseTrendPoint[] = [
		...records.map((r) => ({
			date: r.date,
			record: Math.round(toKg(r.value, r.unit) * 10) / 10,
			source: r.source,
		})),
		...sessionEstimates(history, exercise).map((s) => ({
			date: s.date,
			session: s.valueKg,
		})),
	];
	return points.sort((a, b) => a.date - b.date);
}
