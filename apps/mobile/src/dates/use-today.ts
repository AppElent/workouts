/**
 * Today's date that keeps up with the clock.
 *
 * A screen that reads `todayIsoDate()` once on mount keeps showing yesterday
 * after midnight, and a backgrounded app can sleep through several midnights.
 * So today is re-read at the next local midnight and whenever the app becomes
 * active again.
 */

import { deviceUtcOffsetMinutes, type IsoDate } from "@foundry/core";
import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { todayIsoDate } from "./calendar-day";

function msUntilNextMidnight(now: Date): number {
	const next = new Date(now);
	next.setHours(24, 0, 0, 0);
	return next.getTime() - now.getTime();
}

/** Today and the UTC offset it was read at, on the phone's clock. */
export interface LocalDay {
	today: IsoDate;
	utcOffsetMinutes: number;
}

function readLocalDay(): LocalDay {
	const now = new Date();
	return {
		today: todayIsoDate(now),
		utcOffsetMinutes: deviceUtcOffsetMinutes(now.getTime()),
	};
}

/**
 * Today and its UTC offset, re-read together, so a time zone change on the
 * same date still updates the offset. Every re-read schedules the next
 * midnight afresh, so the timer moves with the time zone.
 */
export function useLocalDay(): LocalDay {
	const [day, setDay] = useState(readLocalDay);

	useEffect(() => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const refresh = () => {
			const next = readLocalDay();
			setDay((current) =>
				current.today === next.today &&
				current.utcOffsetMinutes === next.utcOffsetMinutes
					? current
					: next,
			);
			clearTimeout(timer);
			// A small margin so the timer never lands just before the boundary.
			timer = setTimeout(refresh, msUntilNextMidnight(new Date()) + 1000);
		};
		refresh();
		const subscription = AppState.addEventListener("change", (state) => {
			if (state === "active") refresh();
		});
		return () => {
			clearTimeout(timer);
			subscription.remove();
		};
	}, []);

	return day;
}

export function useToday(): IsoDate {
	return useLocalDay().today;
}
