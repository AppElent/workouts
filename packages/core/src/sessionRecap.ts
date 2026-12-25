import type { TimedLookup } from "./exercise";
import { type DurationUnits, formatDuration } from "./format";
import { fmt, plural } from "./i18n";
import { calculateOneRepMax } from "./oneRepMax";
import { isReferenceEligible, type SetType, workingVolume } from "./strength";
import { type LoadUnit, toKg } from "./units";

type Forms = { one: string; other: string };
type Copy = {
	sameAsLast: string;
	up: string;
	down: string;
	faster: string;
	slower: string;
	deltaNew: string;
	deltaKg: string;
	deltaReps: Forms;
	deltaSets: Forms;
	deltaVolume: string;
	deltaEqual: string;
};
function formatNumber(value: number, locale: string, digits = 2) {
	return value.toLocaleString(locale, { maximumFractionDigits: digits });
}
export type SessionTotals = {
	durationSeconds: number | null;
	volume: number;
	workingSets: number;
	reps: number;
	/** Heaviest working set per exercise, ties to more reps. */
	top: Record<string, { kg: number; reps: number }>;
	/** Working sets and kilograms moved per exercise. */
	byExercise: Record<string, { sets: number; volume: number }>;
};

type SetLike = {
	exerciseId: string;
	weight: number;
	unit: "kg" | "lbs";
	reps: number;
	setType: string;
};

export function totalsOf(
	sets: readonly SetLike[],
	durationSeconds: number | null,
	isTimed: TimedLookup,
): SessionTotals {
	const working = sets.filter((set) => set.setType !== "warmup");
	const top: SessionTotals["top"] = {};
	const byExercise: SessionTotals["byExercise"] = {};
	for (const set of working) {
		const kg = toKg(set.weight, set.unit);
		const sum = byExercise[set.exerciseId] ?? { sets: 0, volume: 0 };
		byExercise[set.exerciseId] = {
			sets: sum.sets + 1,
			volume:
				sum.volume + (isTimed(set.exerciseId) ? 0 : Math.max(0, kg) * set.reps),
		};
		const best = top[set.exerciseId];
		if (!best || kg > best.kg || (kg === best.kg && set.reps > best.reps))
			top[set.exerciseId] = { kg, reps: set.reps };
	}
	return {
		durationSeconds,
		volume: workingVolume(
			working.map((set) => ({
				...set,
				setType: set.setType as SetType,
			})),
			isTimed,
		),
		workingSets: working.length,
		reps: working
			.filter((set) => !isTimed(set.exerciseId))
			.reduce((sum, set) => sum + set.reps, 0),
		top,
		byExercise,
	};
}

/** Under this many seconds apart, two sessions took as long. */
const SAME_SECONDS = 30;
/** `short` fits a quarter-width tile on a small phone. */
export type RecapDelta = {
	text: string;
	short?: string;
	tone: "up" | "flat" | "down";
} | null;

export function statDeltas(
	today: SessionTotals,
	before: SessionTotals | null,
	copy: Copy,
	locale: string,
	units: DurationUnits,
): Record<"duration" | "volume" | "sets" | "reps", RecapDelta> {
	if (!before) return { duration: null, volume: null, sets: null, reps: null };
	const signed = (diff: number, text: string, short?: string): RecapDelta =>
		diff === 0
			? { text: copy.sameAsLast, short: "=", tone: "flat" }
			: {
					text: fmt(diff > 0 ? copy.up : copy.down, { value: text }),
					short: fmt(diff > 0 ? copy.up : copy.down, { value: short ?? text }),
					tone: diff > 0 ? "up" : "down",
				};
	let duration: RecapDelta = null;
	if (today.durationSeconds !== null && before.durationSeconds !== null) {
		const diff = today.durationSeconds - before.durationSeconds;
		const time = formatDurationGap(diff, units);
		duration =
			Math.abs(diff) < SAME_SECONDS
				? { text: copy.sameAsLast, short: "=", tone: "flat" }
				: diff < 0
					? { text: fmt(copy.faster, { time }), short: `−${time}`, tone: "up" }
					: {
							text: fmt(copy.slower, { time }),
							short: `+${time}`,
							tone: "flat",
						};
	}
	// The delta rule (APP-1219): the absolute change in kg, never a percentage.
	const volumeDiff = Math.round(today.volume) - Math.round(before.volume);
	return {
		duration,
		volume:
			today.volume > 0 || before.volume > 0
				? signed(volumeDiff, `${formatNumber(Math.abs(volumeDiff), locale)} kg`)
				: null,
		sets: signed(
			today.workingSets - before.workingSets,
			String(Math.abs(today.workingSets - before.workingSets)),
		),
		reps: signed(
			today.reps - before.reps,
			String(Math.abs(today.reps - before.reps)),
		),
	};
}

export function exerciseDelta(
	exerciseId: string,
	timed: boolean,
	today: SessionTotals,
	before: SessionTotals | null,
	copy: Copy,
	locale: string,
): RecapDelta {
	if (!before) return null;
	const now = today.top[exerciseId];
	const was = before.top[exerciseId];
	if (!now) return null;
	if (!was) return { text: copy.deltaNew, tone: "flat" };
	// A timed set's reps are seconds; a "+n reps" chip would misread them.
	if (timed) return null;
	const kg = Math.round((now.kg - was.kg) * 100) / 100;
	if (kg > 0)
		return {
			text: fmt(copy.deltaKg, { value: formatNumber(kg, locale, 2) }),
			tone: "up",
		};
	if (kg === 0 && now.reps > was.reps)
		return {
			text: plural(locale, now.reps - was.reps, copy.deltaReps),
			tone: "up",
		};
	// Same top set: more work still counts.
	const sum = today.byExercise[exerciseId];
	const prior = before.byExercise[exerciseId];
	if (kg === 0 && now.reps === was.reps && sum && prior) {
		if (sum.sets > prior.sets)
			return {
				text: plural(locale, sum.sets - prior.sets, copy.deltaSets),
				tone: "up",
			};
		const volume = Math.round(sum.volume - prior.volume);
		if (volume > 0)
			return {
				text: fmt(copy.deltaVolume, { value: formatNumber(volume, locale) }),
				tone: "up",
			};
	}
	if (kg === 0 && now.reps === was.reps)
		return { text: copy.deltaEqual, tone: "flat" };
	return null;
}

type Maxes = { measured: number | null; estimated: number | null };
export function recapBest(
	today: Maxes,
	facts: Maxes,
): {
	best: { value: number; measured: boolean } | null;
	was: number | null;
	tag: "newMeasured" | "newEstimated" | "same" | "yourBest" | null;
} {
	const best =
		today.measured !== null &&
		(today.estimated === null || today.measured >= today.estimated)
			? { value: today.measured, measured: true }
			: today.estimated !== null
				? { value: today.estimated, measured: false }
				: null;
	const newMeasured =
		today.measured !== null &&
		(facts.measured === null || today.measured > facts.measured);
	const newEstimated =
		!newMeasured &&
		today.estimated !== null &&
		facts.estimated !== null &&
		Math.round(today.estimated) > Math.round(facts.estimated);
	const was = newMeasured
		? facts.measured
		: best?.measured
			? facts.measured
			: facts.estimated;
	const tag = newMeasured
		? "newMeasured"
		: newEstimated
			? "newEstimated"
			: best && was !== null
				? Math.round(best.value) === Math.round(was)
					? "same"
					: "yourBest"
				: null;
	return {
		best: newMeasured
			? { value: today.measured as number, measured: true }
			: newEstimated
				? { value: today.estimated as number, measured: false }
				: best,
		was,
		tag,
	};
}

type Reference = { value: number; unit: LoadUnit };
export function pastRecord(
	sets: readonly (SetLike & { performanceVerified?: boolean })[],
	exercise: Parameters<typeof isReferenceEligible>[1],
	references?: { measured?: Reference | null; estimated?: Reference | null },
) {
	if (!references) return null;
	const today: Maxes = { measured: null, estimated: null };
	type Load = { kg: number; unit: LoadUnit; reps: number; typedLbs?: number };
	let single: Load | undefined;
	let estimate: Load | undefined;
	for (const set of sets) {
		if (set.setType === "warmup" || !isReferenceEligible(set, exercise))
			continue;
		const kg = toKg(set.weight, set.unit);
		const value = calculateOneRepMax(kg, set.reps).value;
		const row = {
			kg,
			reps: set.reps,
			unit: set.unit,
			typedLbs: set.unit === "lbs" ? set.weight : undefined,
		};
		if (set.reps === 1 && value > (today.measured ?? 0)) {
			today.measured = value;
			single = row;
		}
		if (set.reps > 1 && value > (today.estimated ?? 0)) {
			today.estimated = value;
			estimate = row;
		}
	}
	const kg = (ref?: Reference | null) =>
		ref ? toKg(ref.value, ref.unit) : null;
	const result = recapBest(today, {
		measured: kg(references.measured),
		estimated: kg(references.estimated),
	});
	if (result.tag !== "newMeasured" && result.tag !== "newEstimated")
		return null;
	return {
		...result,
		topLoad: (result.tag === "newMeasured" ? single : estimate) ?? null,
	};
}

/**
 * The gap between two session durations: whole minutes from 60 s ("2 min"),
 * matching the minute-rounded duration tile, and seconds below that ("40 s").
 */
export function formatDurationGap(seconds: number, units: DurationUnits) {
	return formatDuration(
		Math.abs(seconds),
		units,
		Math.abs(seconds) >= 60 ? "minute" : "second",
	);
}

/** Only these three strings may reach an image renderer. Pass saved Set rows. */
export function sessionImage(
	session: { status: string; startTime: number; endTime?: number },
	sets: readonly { setType: string; performanceVerified?: boolean }[],
	locale: string,
	copy: { heading: string; minutes: string; sets: Forms },
) {
	if (session.status !== "completed" || session.endTime == null) return null;
	const elapsed = session.endTime - session.startTime;
	if (!Number.isSafeInteger(elapsed) || elapsed < 0) return null;
	const count = sets.filter(
		(s) =>
			s.performanceVerified === true &&
			(s.setType === "working" ||
				s.setType === "drop" ||
				s.setType === "failure"),
	).length;
	if (!count) return null;
	return {
		heading: copy.heading,
		minutes: fmt(copy.minutes, { count: Math.floor(elapsed / 60000) }),
		sets: plural(locale, count, copy.sets),
	};
}
export type SessionImage = NonNullable<ReturnType<typeof sessionImage>>;
