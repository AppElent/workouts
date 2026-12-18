import type { EnduranceSport } from "@foundry/core";

/**
 * How the newest rolling point compares with the oldest one shown: whole
 * seconds per km for runs, one decimal of km/h for rides. Null without two
 * points or without a difference worth naming.
 */
export function rollingChange(
	points: readonly (number | null)[],
	sport: EnduranceSport,
) {
	const firstIndex = points.findIndex((point) => point !== null);
	const lastIndex = points.findLastIndex((point) => point !== null);
	if (firstIndex < 0 || lastIndex <= firstIndex) return null;
	const first = points[firstIndex] as number;
	const last = points[lastIndex] as number;
	const weeks = lastIndex - firstIndex;
	if (sport === "running") {
		const seconds = Math.round(first - last);
		return seconds === 0
			? null
			: { faster: seconds > 0, amount: Math.abs(seconds), weeks };
	}
	const speed = Math.round((last - first) * 10) / 10;
	return speed === 0
		? null
		: { faster: speed > 0, amount: Math.abs(speed), weeks };
}

/** The average weekly distance of the given weeks, 0 when there are none. */
export function averageWeeklyMeters(
	weeks: readonly { distanceMeters: number }[],
) {
	if (weeks.length === 0) return 0;
	return (
		weeks.reduce((sum, week) => sum + week.distanceMeters, 0) / weeks.length
	);
}
