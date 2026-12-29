import { deviceUtcOffsetMinutes, type IsoDate, isoDateAt } from "@foundry/core";
import { useEffect, useState } from "react";

/** Today on this computer's calendar. */
export function localToday(now = Date.now()): IsoDate {
	return isoDateAt(now, deviceUtcOffsetMinutes(now));
}

function msUntilNextMidnight(now: Date): number {
	const next = new Date(now);
	next.setHours(24, 0, 0, 0);
	return next.getTime() - now.getTime();
}

/**
 * Today's date that keeps up with the clock: re-read at the next local
 * midnight and whenever the tab becomes visible again, since a background
 * tab or a sleeping laptop can miss the timer (APP-2238). Every re-read
 * schedules the next midnight afresh, so a time zone change on the same
 * date moves the timer with it.
 */
export function useToday(): IsoDate {
	const [today, setToday] = useState(localToday);

	useEffect(() => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const refresh = () => {
			setToday(localToday());
			clearTimeout(timer);
			// A small margin so the timer never lands just before the boundary.
			timer = setTimeout(refresh, msUntilNextMidnight(new Date()) + 1000);
		};
		refresh();
		const onVisible = () => {
			if (document.visibilityState === "visible") refresh();
		};
		document.addEventListener("visibilitychange", onVisible);
		window.addEventListener("focus", refresh);
		return () => {
			clearTimeout(timer);
			document.removeEventListener("visibilitychange", onVisible);
			window.removeEventListener("focus", refresh);
		};
	}, []);

	return today;
}
