import { api } from "../../../convex/api";
import { useQuery } from "../../../convex/query-cache";
import { useLocalDay } from "../../../dates/use-today";

/** The weekly check-in for today, as the server estimates it (ADR 0021). */
export function useCheckIn() {
	// Days follow the phone's calendar; the server needs its offset, read
	// with `today` so travel or a clock change moves both, even on one date.
	const { today, utcOffsetMinutes } = useLocalDay();
	const checkIn = useQuery(api.energyBalance.checkIn, {
		today,
		utcOffsetMinutes,
	});
	return { today, utcOffsetMinutes, checkIn };
}

export type CheckIn = NonNullable<ReturnType<typeof useCheckIn>["checkIn"]>;
