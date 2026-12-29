import type { api } from "@convex/_generated/api";
import { plural } from "@foundry/core";
import type { FunctionReturnType } from "convex/server";
import { fmt, type Messages } from "#/lib/i18n";

export type Rotation = NonNullable<FunctionReturnType<typeof api.rotation.get>>;
export type TopSet = NonNullable<NonNullable<Rotation["next"]>["topSet"]>;

/**
 * "62.5 kg × 8", "+10 kg × 12" with added load on bodyweight, "12 reps"
 * without a load, and "45 s" (or "+10 kg × 45 s") on a hold. Same shape as
 * the phone's Next up card.
 */
export function formatTopSet(
	set: TopSet,
	locale: string,
	copy: Messages["rotation"],
) {
	const count = set.timed
		? fmt(copy.seconds, { count: set.reps })
		: plural(locale, set.reps, copy.repCount);
	if (!(set.weight > 0)) return count;
	const weight = new Intl.NumberFormat(locale, {
		maximumFractionDigits: set.unit === "lbs" ? 1 : 2,
	}).format(set.weight);
	const load = `${set.bodyweight ? "+" : ""}${weight} ${set.unit}`;
	return `${load} × ${set.timed ? count : set.reps}`;
}
