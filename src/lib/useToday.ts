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
 * tab or a sleeping laptop can miss the timer (APP-2238).
 */
export function useToday(): IsoDate {
	const [today, setToday] = useState(localToday);

	// biome-ignore lint/correctness/useExhaustiveDependencies: each new day schedules the next midnight.
	useEffect(() => {
		const refresh = () => setToday(localToday());
		refresh();
		// A small margin so the timer never lands just before the boundary.
		const timer = setTimeout(refresh, msUntilNextMidnight(new Date()) + 1000);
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
	}, [today]);

	return today;
}
