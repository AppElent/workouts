/**
 * The rotation editor (APP-1224, `designs/app/rotation_final.md`): the
 * person's routines in the order they train them, repeats allowed, and which
 * one is next. `rotation.save` replaces the whole rotation, so the editor
 * holds the list and sends it back complete; an empty list clears it.
 */
import { useMutation } from "convex/react";
import { useState } from "react";
import { View } from "react-native";
import { api, type Id } from "../../../convex/api";
import { useQuery } from "../../../convex/query-cache";
import { useRoutines } from "../../../data/session-data";
import { fmt, useI18n } from "../../../i18n";
import { spacing } from "../../../theme";
import { useConfirm } from "../../../ui/confirm-dialog";
import { FormScreen, TextAction } from "../../../ui/form";
import { InsetList, InsetRow } from "../../../ui/inset-list";
import { SelectionMenu } from "../../../ui/selection-menu";
import type { RowAction } from "../../../ui/swipeable-row";
import { AppText } from "../../../ui/text";
import { useToast } from "../../../ui/toast";
import { useWriteFailureMessage } from "../../../ui/use-screen-write";
import { EditorStatus } from "../components/editor-status";
import type { Rotation } from "./rotation-format";

type Routines = NonNullable<ReturnType<typeof useRoutines>>;

/** Matches `MAX_ROTATION_LENGTH` in `convex/lib/rotation.ts`. */
const MAX_ROTATION_LENGTH = 20;

export function RotationEditorScreen({ onClose }: { onClose: () => void }) {
	const copy = useI18n().t.rotation;
	const rotation = useQuery(api.rotation.get, {});
	const routines = useRoutines();
	if (rotation === undefined || routines === undefined)
		return <EditorStatus label={copy.loading} />;
	return (
		<RotationEditorForm
			rotation={rotation}
			routines={routines}
			onClose={onClose}
		/>
	);
}

/** Moves the entry at `from` to `to`, keeping which entry is next. */
export function moveEntry(
	ids: readonly Id<"routines">[],
	next: number,
	from: number,
	to: number,
) {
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
export function removeEntry(
	ids: readonly Id<"routines">[],
	next: number,
	at: number,
) {
	const left = ids.filter((_, index) => index !== at);
	const shifted = at < next ? next - 1 : next;
	return { ids: left, next: shifted < left.length ? shifted : 0 };
}

function RotationEditorForm({
	rotation,
	routines,
	onClose,
}: {
	rotation: Rotation | null;
	routines: Routines;
	onClose: () => void;
}) {
	const errorMessage = useWriteFailureMessage();
	const toast = useToast();
	const confirm = useConfirm();
	const copy = useI18n().t.rotation;
	const save = useMutation(api.rotation.save);
	const [state, setState] = useState(() => ({
		ids: rotation?.routineIds ?? [],
		next: rotation?.nextIndex ?? 0,
	}));
	const [busy, setBusy] = useState(false);
	const names = new Map(routines.map((routine) => [routine._id, routine.name]));
	const shown = state.ids;
	const dirty =
		state.next !== (rotation?.nextIndex ?? 0) ||
		state.ids.join() !== (rotation?.routineIds ?? []).join();

	async function write(ids: readonly Id<"routines">[], next: number) {
		if (busy) return;
		setBusy(true);
		try {
			await save({ routineIds: [...ids], nextIndex: ids.length ? next : 0 });
			onClose();
		} catch (error) {
			// Keep the list as edited so the person can retry.
			toast.error(errorMessage(error, copy.saveError));
		} finally {
			setBusy(false);
		}
	}
	async function clear() {
		if (
			await confirm({
				title: copy.clearTitle,
				message: copy.clearMessage,
				confirmLabel: copy.clear,
				cancelLabel: copy.cancel,
				destructive: true,
			})
		)
			await write([], 0);
	}

	return (
		<FormScreen
			avoidKeyboard={false}
			primaryAction={{
				label: busy ? copy.saving : copy.save,
				onPress: () => void write(shown, state.next),
				loading: busy,
				disabled: busy || !dirty,
			}}
		>
			{shown.length === 0 ? (
				<AppText variant="secondary">{copy.orderEmpty}</AppText>
			) : (
				<InsetList compact header={copy.order} footer={copy.help}>
					{shown.map((id, index) => {
						// A routine deleted on another device is pruned server-side; until the
						// list catches up it has no name here.
						const name = names.get(id) ?? "…";
						const move = (to: number) =>
							setState((s) => moveEntry(s.ids, s.next, index, to));
						const actions: RowAction[] = [];
						if (index > 0)
							actions.push({
								key: "up",
								label: copy.moveUp,
								systemImage: "arrow.up",
								swipe: false,
								onPress: () => move(index - 1),
							});
						if (index < shown.length - 1)
							actions.push({
								key: "down",
								label: copy.moveDown,
								systemImage: "arrow.down",
								swipe: false,
								onPress: () => move(index + 1),
							});
						if (index !== state.next)
							actions.push({
								key: "next",
								label: copy.makeNext,
								systemImage: "flag",
								swipe: false,
								onPress: () => setState((s) => ({ ...s, next: index })),
							});
						actions.push({
							key: "remove",
							label: copy.remove,
							systemImage: "minus.circle",
							destructive: true,
							fullSwipe: false,
							onPress: () => setState((s) => removeEntry(s.ids, s.next, index)),
						});
						return (
							<InsetRow
								// biome-ignore lint/suspicious/noArrayIndexKey: repeats are allowed, so the position is part of the identity.
								key={`${index}:${id}`}
								id={`${index}:${id}`}
								title={`${index + 1}. ${name}`}
								secondary={index === state.next ? copy.next : undefined}
								actions={actions}
								trailing={
									<SelectionMenu
										trigger="ellipsis"
										label={name}
										accessibilityLabel={fmt(copy.actionsFor, { name })}
										disabled={busy}
										groups={[
											{
												options: actions.map((action) => ({
													id: action.key,
													label: action.label,
													destructive: action.destructive,
												})),
											},
										]}
										onSelect={(key) =>
											actions.find((action) => action.key === key)?.onPress()
										}
									/>
								}
							/>
						);
					})}
				</InsetList>
			)}
			{routines.length === 0 ? (
				<AppText variant="secondary">{copy.noRoutines}</AppText>
			) : (
				<InsetList compact header={copy.add}>
					{routines.map((routine) => (
						<InsetRow
							key={routine._id}
							id={routine._id}
							title={routine.name}
							value="+"
							accessibilityLabel={fmt(copy.addFor, { name: routine.name })}
							onPress={() =>
								setState((s) =>
									s.ids.length >= MAX_ROTATION_LENGTH
										? s
										: { ...s, ids: [...s.ids, routine._id] },
								)
							}
						/>
					))}
				</InsetList>
			)}
			{rotation ? (
				<View style={{ alignItems: "flex-start", paddingTop: spacing.sm }}>
					<TextAction
						label={copy.clear}
						tone="destructive"
						onPress={() => void clear()}
						disabled={busy}
					/>
				</View>
			) : null}
		</FormScreen>
	);
}
