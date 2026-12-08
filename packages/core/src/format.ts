// Locale-neutral formatters. Anything with words or decimal separators is
// rendered by the apps from the numbers these helpers work with.

const pad = (value: number) => String(value).padStart(2, "0");

/** "0:42", "12:30", and "1:02:47" from an hour. Partial seconds are dropped. */
export function formatClock(totalSeconds: number): string {
	const safe = Number.isFinite(totalSeconds)
		? Math.max(0, Math.floor(totalSeconds))
		: 0;
	const hours = Math.floor(safe / 3600);
	const minutes = Math.floor((safe % 3600) / 60);
	const seconds = safe % 60;
	return hours > 0
		? `${hours}:${pad(minutes)}:${pad(seconds)}`
		: `${minutes}:${pad(seconds)}`;
}

/** The unit words a duration is written with, from the app's message catalog. */
export type DurationUnits = {
	readonly hour: string;
	readonly minute: string;
	readonly second: string;
};

/**
 * Foundry's one duration formatter: always with units, never a bare clock.
 * "minute" precision rounds to the minute ("24 min", "2 h 28 min", "1 h") and
 * keeps seconds only under a minute ("45 s"); "second" precision keeps every
 * part ("24 min 21 s", "1 h 24 min 21 s"). Rest timers and the running session
 * clock count down or up live and stay on `formatClock`.
 */
export function formatDuration(
	totalSeconds: number,
	units: DurationUnits,
	precision: "minute" | "second" = "minute",
): string {
	const safe = Number.isFinite(totalSeconds)
		? Math.max(0, Math.floor(totalSeconds))
		: 0;
	// Nothing at minute precision reads "0 min", not "0 s".
	if (precision === "minute" && safe === 0) return `0 ${units.minute}`;
	if (precision === "minute" && safe >= 60) {
		const minutesTotal = Math.round(safe / 60);
		const hours = Math.floor(minutesTotal / 60);
		const minutes = minutesTotal % 60;
		return [
			hours ? `${hours} ${units.hour}` : "",
			minutes || !hours ? `${minutes} ${units.minute}` : "",
		]
			.filter(Boolean)
			.join(" ");
	}
	const hours = Math.floor(safe / 3600);
	const minutes = Math.floor((safe % 3600) / 60);
	const seconds = safe % 60;
	const parts = [
		hours ? `${hours} ${units.hour}` : "",
		minutes ? `${minutes} ${units.minute}` : "",
		seconds || safe === 0 ? `${seconds} ${units.second}` : "",
	];
	return parts.filter(Boolean).join(" ");
}

/** How a value moved against the one it is compared with. */
export type Change = {
	readonly direction: "up" | "down" | "same";
	/** The absolute change, never negative, in the value's own unit. */
	readonly amount: number;
};

/**
 * The delta rule (APP-1219): a change is always the absolute difference in the
 * value's unit, never a percentage, so a small or zero base cannot read as
 * "▲ 1279%". Null when there is nothing to compare with. Round both values to
 * what is shown first, so an unshown fraction never reads as a change.
 */
export function changeFrom(
	current: number,
	base: number | null | undefined,
): Change | null {
	if (base === null || base === undefined) return null;
	if (!Number.isFinite(current) || !Number.isFinite(base)) return null;
	const diff = current - base;
	if (diff === 0) return { direction: "same", amount: 0 };
	return { direction: diff > 0 ? "up" : "down", amount: Math.abs(diff) };
}

/** "4:05 /km" for a pace in seconds per kilometre; null when there is none. */
export function formatPace(secondsPerKilometer: number | null): string | null {
	if (secondsPerKilometer === null || !Number.isFinite(secondsPerKilometer))
		return null;
	const rounded = Math.round(secondsPerKilometer);
	return `${Math.floor(rounded / 60)}:${pad(rounded % 60)} /km`;
}
