import { describe, expect, it } from "vitest";
import { MESSAGES } from "#/lib/i18n";
import {
	formatDuration,
	formatLastDay,
	formatVolume,
	monthKey,
	sessionMeta,
	sessionName,
} from "./sessionFormat";

const nl = MESSAGES.nl.train.summary;
const en = MESSAGES.en.train.summary;
const at = new Date(2026, 11, 7, 18, 5).getTime();

describe("session summaries", () => {
	it("writes durations in hours and minutes", () => {
		expect(formatDuration(nl, 58 * 60)).toBe("58 min");
		expect(formatDuration(nl, 72 * 60)).toBe("1 u 12 min");
		expect(formatDuration(en, 72 * 60)).toBe("1 h 12 min");
	});

	it("groups thousands by locale", () => {
		expect(formatVolume("nl", 8420)).toBe("8.420 kg");
		expect(formatVolume("en", 8420)).toBe("8,420 kg");
		expect(formatVolume("en", 0)).toBe("—");
		expect(formatVolume("en", undefined)).toBe("—");
	});

	it("names an unnamed session after its day", () => {
		expect(sessionName("nl", nl, { date: at })).toBe("Training 7 dec");
		expect(sessionName("en", en, { name: "Push A", date: at })).toBe("Push A");
	});

	it("joins date, duration and sets", () => {
		expect(
			sessionMeta("nl", nl, { date: at, durationSeconds: 3480, setCount: 18 }),
		).toBe("ma 7 dec · 58 min · 18 sets");
		expect(
			sessionMeta("en", en, { date: at, durationSeconds: 60, setCount: 1 }),
		).toBe("Mon, Dec 7 · 1 min · 1 set");
	});

	it("leaves out sets a session too large to count has none of (APP-2053)", () => {
		expect(sessionMeta("nl", nl, { date: at, durationSeconds: 3480 })).toBe(
			"ma 7 dec · 58 min",
		);
	});

	it("keys months in local time", () => {
		expect(monthKey(at)).toBe(monthKey(new Date(2026, 11, 31).getTime()));
		expect(monthKey(at)).not.toBe(monthKey(new Date(2026, 10, 30).getTime()));
	});
});

describe("formatLastDay", () => {
	it("leaves out the year within the current year", () => {
		const now = new Date(2026, 11, 9).getTime();
		expect(formatLastDay("nl", at, now)).toBe("ma 7 dec");
		expect(formatLastDay("en", at, now)).toBe("Mon, Dec 7");
	});

	it("adds the year for an earlier year", () => {
		const now = new Date(2027, 0, 2).getTime();
		expect(formatLastDay("nl", at, now)).toBe("ma 7 dec 2026");
		expect(formatLastDay("en", at, now)).toBe("Mon, Dec 7, 2026");
	});
});
