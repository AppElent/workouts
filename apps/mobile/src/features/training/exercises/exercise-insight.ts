/**
 * What an exercise's history says at a glance (APP-255): the 1RM trend, the
 * best set, recent volume, and every session with what each set was worth.
 * Pure, so the overview screen stays a layout.
 */
import {
	calculateOneRepMax,
	changeFrom,
	convertLoad,
	type LoadUnit,
	longestHold,
	type SetType,
} from "@foundry/core";

const DAY = 24 * 60 * 60 * 1000;
const VOLUME_DAYS = 28;
const TREND_WEEKS = 12;

type HistorySet = {
	_id: string;
	sessionId: string;
	sessionDate: number;
	sessionName?: string | null;
	setNumber: number;
	weight: number;
	unit: LoadUnit;
	reps: number;
	rpe?: number;
	notes?: string;
	setType: SetType;
	performanceVerified?: boolean;
	/** Absent when the session is gone. */
	sessionStatus?: "active" | "completed" | "cancelled";
};
type OneRepMax = { value: number; unit: LoadUnit; date: number };

export const dayOf = (time: number) => {
	const date = new Date(time);
	return new Date(
		date.getFullYear(),
		date.getMonth(),
		date.getDate(),
	).getTime();
};

/** One point per day, the highest; several records on a day would draw a spike. */
export function dailyBest(records: readonly OneRepMax[]) {
	const byDay = new Map<number, number>();
	for (const record of records) {
		const day = dayOf(record.date);
		const kg = convertLoad(record.value, record.unit, "kg");
		byDay.set(day, Math.max(byDay.get(day) ?? 0, kg));
	}
	return [...byDay.entries()]
		.sort(([a], [b]) => a - b)
		.map(([date, kg]) => ({ date, kg }));
}

/**
 * Every session estimate as its own point, marking those that share a local
 * day with another session: the phone's charts key a point by its label, so
 * those labels need the time to stay apart (APP-2068).
 */
export function sessionDays(
	points: readonly { date: number; valueKg: number }[],
) {
	const perDay = new Map<number, number>();
	for (const point of points) {
		const day = dayOf(point.date);
		perDay.set(day, (perDay.get(day) ?? 0) + 1);
	}
	return [...points]
		.sort((a, b) => a.date - b.date)
		.map((point) => ({
			date: point.date,
			kg: point.valueKg,
			sharedDay: (perDay.get(dayOf(point.date)) ?? 0) > 1,
		}));
}

/**
 * The 1RM trend: the best record per day, up to the day the current 1RM was
 * set, ending at the current value. A later estimate that the session rule
 * does not use never pulls the line past the headline.
 */
export function trendPoints(
	records: readonly OneRepMax[],
	current: OneRepMax | null,
) {
	if (!current) return dailyBest(records);
	const day = dayOf(current.date);
	const kg = convertLoad(current.value, current.unit, "kg");
	const upTo = dailyBest(records).filter((point) => point.date < day);
	return [...upTo, { date: day, kg }];
}

export function exerciseInsight(
	history: readonly HistorySet[],
	records: readonly OneRepMax[],
	now: number,
	/** A hold counts seconds, so there is no load per rep to add up. */
	timed = false,
	/**
	 * The 1RM the headline shows (the session rule: Measured, or a newer
	 * Manual, else Estimated). The trend ends at it, so "▲ x kg" is the change
	 * to the number above it (APP-624).
	 */
	current: OneRepMax | null = null,
) {
	const working = history.filter((set) => set.setType !== "warmup");
	const kgOf = (set: HistorySet) => convertLoad(set.weight, set.unit, "kg");

	let best: { kg: number; reps: number; date: number } | null = null;
	if (timed) {
		// The web's rule: warm-ups and unconfirmed sets do not count (APP-932).
		const hold = longestHold(history);
		if (hold)
			best = { kg: kgOf(hold), reps: hold.reps, date: hold.sessionDate };
	} else
		for (const set of working) {
			const kg = kgOf(set);
			if (!best || kg > best.kg || (kg === best.kg && set.reps > best.reps))
				best = { kg, reps: set.reps, date: set.sessionDate };
		}

	// Completed sessions only, as the 1RM trend and the web's weekly volume
	// count them (APP-2072).
	const counted = working.filter((set) => set.sessionStatus === "completed");
	const volumeBetween = (from: number, to: number) =>
		timed
			? 0
			: counted
					.filter((set) => set.sessionDate >= from && set.sessionDate < to)
					.reduce((sum, set) => sum + Math.max(0, kgOf(set)) * set.reps, 0);
	const volume = volumeBetween(now - VOLUME_DAYS * DAY, now + DAY);
	const volumeBefore = volumeBetween(
		now - 2 * VOLUME_DAYS * DAY,
		now - VOLUME_DAYS * DAY,
	);

	const sessionIds = new Set(history.map((set) => set.sessionId));
	const firstDate = history.reduce<number | null>(
		(first, set) =>
			first === null ? set.sessionDate : Math.min(first, set.sessionDate),
		null,
	);

	const points = trendPoints(records, current);
	const recent = points.filter(
		(point) => point.date >= now - TREND_WEEKS * 7 * DAY,
	);
	const trend =
		recent.length >= 2
			? {
					kg:
						Math.round(((recent.at(-1)?.kg ?? 0) - (recent[0]?.kg ?? 0)) * 10) /
						10,
					weeks: Math.max(
						1,
						Math.round(
							((recent.at(-1)?.date ?? now) - (recent[0]?.date ?? now)) /
								(7 * DAY),
						),
					),
				}
			: null;

	const bestEstimate = timed
		? null
		: working.reduce<number | null>((top, set) => {
				const kg = kgOf(set);
				if (kg <= 0) return top;
				const value = calculateOneRepMax(kg, set.reps).value;
				return top === null ? value : Math.max(top, value);
			}, null);

	const groups = new Map<string, HistorySet[]>();
	for (const set of history)
		groups.set(set.sessionId, [...(groups.get(set.sessionId) ?? []), set]);
	const sessions = [...groups.values()]
		.map((sets) => {
			const ordered = [...sets].sort((a, b) => a.setNumber - b.setNumber);
			const rows = ordered.map((set) => {
				const kg = kgOf(set);
				const estimate =
					timed || kg <= 0 || set.setType === "warmup"
						? null
						: calculateOneRepMax(kg, set.reps).value;
				return {
					id: set._id,
					weight: set.weight,
					unit: set.unit,
					reps: set.reps,
					rpe: set.rpe ?? null,
					notes: set.notes?.trim() ?? "",
					setType: set.setType,
					estimate,
					record:
						estimate !== null &&
						bestEstimate !== null &&
						Math.round(estimate) >= Math.round(bestEstimate),
				};
			});
			const top = rows.reduce<number | null>(
				(max, row) =>
					row.estimate === null
						? max
						: max === null
							? row.estimate
							: Math.max(max, row.estimate),
				null,
			);
			const first = ordered[0] as HistorySet;
			return {
				sessionId: first.sessionId,
				date: first.sessionDate,
				name: first.sessionName ?? null,
				rows,
				best: top,
			};
		})
		.sort((a, b) => b.date - a.date);

	return {
		best,
		volume: Math.round(volume),
		// The delta rule (APP-1219): the change in kg against the four weeks
		// before, never a percentage. Nothing to compare with before the first
		// session that falls in that earlier window.
		volumeChange:
			firstDate !== null && firstDate < now - VOLUME_DAYS * DAY && !timed
				? changeFrom(Math.round(volume), Math.round(volumeBefore))
				: null,
		sessionCount: sessionIds.size,
		firstDate,
		points,
		trend,
		sessions,
	};
}
