/**
 * Editing a routine rotation (APP-1224, ADR 0020): the pure list operations
 * the phone and web editors share. `rotation.save` replaces the whole list,
 * so an editor keeps a draft of ids and the position of the next one.
 */

/** The most routines a rotation holds. */
export const MAX_ROTATION_LENGTH = 20;

export type RotationEdit<Id extends string> = {
	ids: readonly Id[];
	next: number;
};

export type RotationBase<Id extends string> = {
	routineIds: Id[];
	nextIndex: number;
} | null;

/** Moves the entry at `from` to `to`, keeping which entry is next. */
export function moveEntry<Id extends string>(
	ids: readonly Id[],
	next: number,
	from: number,
	to: number,
): RotationEdit<Id> {
	const moved = [...ids];
	const [entry] = moved.splice(from, 1);
	if (entry === undefined) return { ids: moved, next };
	moved.splice(to, 0, entry);
	const order = ids.map((_, index) => index);
	const [index] = order.splice(from, 1);
	order.splice(to, 0, index ?? from);
	return { ids: moved, next: Math.max(0, order.indexOf(next)) };
}

/** Removes the entry at `at`; the next one stays, or becomes the following, wrapping. */
export function removeEntry<Id extends string>(
	ids: readonly Id[],
	next: number,
	at: number,
): RotationEdit<Id> {
	const left = ids.filter((_, index) => index !== at);
	const shifted = at < next ? next - 1 : next;
	return { ids: left, next: shifted < left.length ? shifted : 0 };
}

/** Appends a routine, up to `MAX_ROTATION_LENGTH`; the next one stays. */
export function appendEntry<Id extends string>(
	ids: readonly Id[],
	next: number,
	id: Id,
): RotationEdit<Id> {
	return {
		ids: ids.length >= MAX_ROTATION_LENGTH ? ids : [...ids, id],
		next,
	};
}

/** Whether a draft is back to the rotation it started from. */
export function sameAsBase<Id extends string>({
	ids,
	next,
	base,
}: RotationEdit<Id> & { base: RotationBase<Id> }) {
	const baseIds = base?.routineIds ?? [];
	return (
		ids.length === baseIds.length &&
		ids.every((id, index) => id === baseIds[index]) &&
		(ids.length === 0 || next === (base?.nextIndex ?? 0))
	);
}
