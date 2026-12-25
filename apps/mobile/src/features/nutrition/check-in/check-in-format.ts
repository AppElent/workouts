import { fmt, type GoalRate, type IsoDate, plural } from "@foundry/core";
import { isoDateToLocalDate } from "../../../dates/calendar-day";
import { dateLocale, type Locale, type Messages } from "../../../i18n";

type Copy = Messages["checkIn"];

export const RATE_KEYS = ["lose05", "lose025", "maintain", "gain025"] as const;
export type RateKey = (typeof RATE_KEYS)[number];

const RATE_VALUES: Record<RateKey, GoalRate> = {
	lose05: -0.5,
	lose025: -0.25,
	maintain: 0,
	gain025: 0.25,
};

export function rateValue(key: RateKey): GoalRate {
	return RATE_VALUES[key];
}

/** The segment for a saved rate; an unknown one reads as maintain. */
export function rateKey(value: number): RateKey {
	return RATE_KEYS.find((key) => RATE_VALUES[key] === value) ?? "maintain";
}

/** "▼ 0,4 kg per week", neutral (APP-1219 delta rule). */
export function trendText(
	weeklyChangeKg: number,
	locale: string,
	copy: Copy,
): string {
	const value = Math.abs(weeklyChangeKg).toLocaleString(locale, {
		maximumFractionDigits: 1,
		minimumFractionDigits: 1,
	});
	if (value === (0).toLocaleString(locale, { minimumFractionDigits: 1 }))
		return copy.trendSame;
	return fmt(weeklyChangeKg < 0 ? copy.trendDown : copy.trendUp, { value });
}

/** "4 more complete days and 2 more weigh-ins", leaving out what is enough. */
export function missingText(
	missing: { completeDays: number; weighIns: number },
	locale: string,
	copy: Copy,
): string {
	const parts = [
		missing.completeDays > 0
			? plural(locale, missing.completeDays, copy.moreDays)
			: null,
		missing.weighIns > 0
			? plural(locale, missing.weighIns, copy.moreWeighIns)
			: null,
	].filter((part): part is string => part !== null);
	return parts.length === 2
		? fmt(copy.and, { first: parts[0], second: parts[1] })
		: (parts[0] ?? "");
}

/** "ma 4 jan." / "Mon 4 Jan". */
export function shortDate(date: IsoDate, locale: Locale): string {
	return isoDateToLocalDate(date).toLocaleDateString(dateLocale(locale), {
		weekday: "short",
		day: "numeric",
		month: "short",
	});
}
