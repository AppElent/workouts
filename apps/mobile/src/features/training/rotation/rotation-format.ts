import type { FunctionReturnType } from "convex/server";
import type { api } from "../../../convex/api";
import { type Locale, plural } from "../../../i18n";
import {
	formatNumber,
	formatSeconds,
} from "../../strength-session/session-format";

export type Rotation = NonNullable<FunctionReturnType<typeof api.rotation.get>>;
export type TopSet = NonNullable<NonNullable<Rotation["next"]>["topSet"]>;

/**
 * "62,5 kg × 8", "+10 kg × 12" with added load on bodyweight, "12 reps"
 * without a load, and "45 s" (or "+10 kg × 45 s") on a hold.
 */
export function formatTopSet(
	set: TopSet,
	locale: Locale,
	repCount: { one: string; other: string },
) {
	const count = set.timed
		? formatSeconds(set.reps, locale)
		: `${set.reps} ${plural(locale, set.reps, repCount)}`;
	if (!(set.weight > 0)) return count;
	const load = `${set.bodyweight ? "+" : ""}${formatNumber(set.weight, locale, set.unit === "lbs" ? 1 : 2)} ${set.unit}`;
	return `${load} × ${set.timed ? count : set.reps}`;
}
