import { isoWeekKeyMonday, type Locale } from "@foundry/core";

/** A short day and month, such as "Nov 26" or "26 nov". */
export function formatShortDate(locale: Locale, at: number): string {
	return new Intl.DateTimeFormat(locale, {
		month: "short",
		day: "numeric",
	}).format(new Date(at));
}

/** A clock time, such as "6:05 PM" or "18:05". */
export function formatTime(locale: Locale, at: number): string {
	return new Intl.DateTimeFormat(locale, {
		hour: "numeric",
		minute: "2-digit",
	}).format(new Date(at));
}

/** A day, month and year, such as "Nov 26, 2026" or "26 nov 2026". */
export function formatMediumDate(locale: Locale, at: number): string {
	return new Intl.DateTimeFormat(locale, {
		month: "short",
		day: "numeric",
		year: "numeric",
	}).format(new Date(at));
}

/**
 * An ISO week key such as "2026-W49" as the short date of its Monday, such as
 * "Nov 30" or "30 nov". A malformed key comes back unchanged.
 */
export function formatWeekLabel(locale: Locale, weekKey: string): string {
	const monday = isoWeekKeyMonday(weekKey);
	if (!monday) return weekKey;
	return new Intl.DateTimeFormat(locale, {
		month: "short",
		day: "numeric",
		timeZone: "UTC",
	}).format(new Date(`${monday}T00:00:00Z`));
}
