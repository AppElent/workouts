import { deviceUtcOffsetMinutes } from "@foundry/core";
import { api } from "../../../convex/api";
import { useQuery } from "../../../convex/query-cache";
import { useToday } from "../../../dates/use-today";

/** The weekly check-in for today, as the server estimates it (ADR 0020). */
export function useCheckIn() {
	const today = useToday();
	// Days follow the phone's calendar; the server needs its offset, read on
	// every render so travel or a clock change is picked up with `today`.
	const utcOffsetMinutes = deviceUtcOffsetMinutes();
	const checkIn = useQuery(api.energyBalance.checkIn, {
		today,
		utcOffsetMinutes,
	});
	return { today, utcOffsetMinutes, checkIn };
}

export type CheckIn = NonNullable<ReturnType<typeof useCheckIn>["checkIn"]>;
