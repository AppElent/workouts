import { fmt, type Locale, plural } from "@foundry/core";
import type { Messages } from "#/lib/i18n";

type Summary = Messages["train"]["summary"];

/** "ma 7 dec" / "Mon, Dec 7". */
export function formatSessionDay(locale: Locale, at: number) {
	return new Intl.DateTimeFormat(locale, {
		weekday: "short",
		day: "numeric",
		month: "short",
	}).format(new Date(at));
}

/**
 * "ma 7 dec" / "Mon, Dec 7", with the year added when `at` is not in the
 * current year ("di 3 dec 2025"); the Train hub's "last <date>".
 */
export function formatLastDay(locale: Locale, at: number, now = Date.now()) {
	const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear();
	return new Intl.DateTimeFormat(locale, {
		weekday: "short",
		day: "numeric",
		month: "short",
		...(sameYear ? {} : { year: "numeric" }),
	}).format(new Date(at));
}

/** "December 2026", the History month heading. */
export function formatMonth(locale: Locale, at: number) {
	return new Intl.DateTimeFormat(locale, {
		month: "long",
		year: "numeric",
	}).format(new Date(at));
}

/** A key per calendar month in local time, for grouping History. */
export function monthKey(at: number) {
	const date = new Date(at);
	return `${date.getFullYear()}-${date.getMonth()}`;
}

/** "58 min" or "1 h 12 min". */
export function formatDuration(t: Summary, seconds: number) {
	const total = Math.max(0, Math.round(seconds / 60));
	const hours = Math.floor(total / 60);
	const minutes = total % 60;
	return hours > 0
		? fmt(t.hoursMinutes, { hours, minutes })
		: fmt(t.minutes, { minutes });
}

/**
 * "8.420 kg", or "—" when no weight was moved (timed or bodyweight sets) or
 * the volume is unavailable (a session too large to sum, APP-2053).
 */
export function formatVolume(locale: Locale, kg: number | undefined) {
	if (kg === undefined || kg <= 0) return "—";
	return `${new Intl.NumberFormat(locale).format(Math.round(kg))} kg`;
}

/** The session's name, or "Training 3 dec" when it has none. */
export function sessionName(
	locale: Locale,
	t: Summary,
	session: { name?: string; date: number },
) {
	return (
		session.name ??
		fmt(t.unnamed, {
			date: new Intl.DateTimeFormat(locale, {
				day: "numeric",
				month: "short",
			}).format(new Date(session.date)),
		})
	);
}

/** "ma 7 dec · 58 min · 18 sets"; without the sets when they are unavailable. */
export function sessionMeta(
	locale: Locale,
	t: Summary,
	session: { date: number; durationSeconds: number; setCount?: number },
) {
	return [
		formatSessionDay(locale, session.date),
		formatDuration(t, session.durationSeconds),
		...(session.setCount === undefined
			? []
			: [plural(locale, session.setCount, t.sets)]),
	].join(" · ");
}

/** Finished sessions grouped by local calendar month, newest first. */
export function groupByMonth<T extends { date: number }>(
	sessions: readonly T[],
) {
	const groups: { key: string; at: number; sessions: T[] }[] = [];
	for (const session of sessions) {
		const key = monthKey(session.date);
		const last = groups.at(-1);
		if (last?.key === key) last.sessions.push(session);
		else groups.push({ key, at: session.date, sessions: [session] });
	}
	return groups;
}
