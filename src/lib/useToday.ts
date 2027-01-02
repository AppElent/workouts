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

/** Today and the UTC offset it was read at, on this computer's clock. */
export interface LocalDay {
	today: IsoDate;
	utcOffsetMinutes: number;
}

function readLocalDay(): LocalDay {
	const now = Date.now();
	const utcOffsetMinutes = deviceUtcOffsetMinutes(now);
	return { today: isoDateAt(now, utcOffsetMinutes), utcOffsetMinutes };
}

/**
 * Today's date and UTC offset, kept up with the clock: re-read at the next
 * local midnight and whenever the tab becomes visible again, since a
 * background tab or a sleeping laptop can miss the timer (APP-2238). A time
 * zone change on the same date still updates the offset, and every re-read
 * schedules the next midnight afresh.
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

	return day;
}

/** Today's date that keeps up with the clock; see `useLocalDay`. */
export function useToday(): IsoDate {
	return useLocalDay().today;
}
