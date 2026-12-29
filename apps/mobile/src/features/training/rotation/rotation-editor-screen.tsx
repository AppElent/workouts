/**
 * The rotation editor (APP-1224, `designs/app/rotation_final.md`): the
 * person's routines in the order they train them, repeats allowed, and which
 * one is next. `rotation.save` replaces the whole rotation, so the editor
 * holds the list and sends it back complete; an empty list clears it.
 *
 * Until the first edit the editor follows the live rotation, so a finish or a
 * skip elsewhere shows up. The first edit takes a draft and remembers the
 * rotation it started from; the server refuses the save when that has changed
 * since, and the editor then drops the draft and follows the live one again.
 */
import { parseConvexError } from "@foundry/core";
import { useMutation } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { api, type Id } from "../../../convex/api";
import { useOnline } from "../../../convex/online";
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

export function RotationEditorScreen({
	onClose,
	onBusyChange,
	onDirtyChange,
}: {
	onClose: () => void;
	/** The route holds the screen (no Cancel, swipe or back) while saving. */
	onBusyChange?: (busy: boolean) => void;
	/** The route asks before a dismissal loses unsaved edits. */
	onDirtyChange?: (dirty: boolean) => void;
}) {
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
			onBusyChange={onBusyChange}
			onDirtyChange={onDirtyChange}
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

type Base = { routineIds: Id<"routines">[]; nextIndex: number } | null;
type Draft = { ids: readonly Id<"routines">[]; next: number; base: Base };

/** Whether a draft is back to the rotation it started from. */
export function sameAsBase({ ids, next, base }: Draft) {
	const baseIds = base?.routineIds ?? [];
	return (
		ids.length === baseIds.length &&
		ids.every((id, index) => id === baseIds[index]) &&
		(ids.length === 0 || next === (base?.nextIndex ?? 0))
	);
}

function RotationEditorForm({
	rotation,
	routines,
	onClose,
	onBusyChange,
	onDirtyChange,
}: {
	rotation: Rotation | null;
	routines: Routines;
	onClose: () => void;
	onBusyChange?: (busy: boolean) => void;
	onDirtyChange?: (dirty: boolean) => void;
}) {
	const errorMessage = useWriteFailureMessage();
	const toast = useToast();
	const confirm = useConfirm();
	const online = useOnline();
	// Read when the write starts, not when Clear opened its confirmation.
	const onlineNow = useRef(online);
	onlineNow.current = online;
	const { t } = useI18n();
	const copy = t.rotation;
	const save = useMutation(api.rotation.save);
	const live: Base = rotation
		? { routineIds: rotation.routineIds, nextIndex: rotation.nextIndex }
		: null;
	const [draft, setDraft] = useState<Draft | null>(null);
	const writing = useRef(false);
	const [busy, setBusyState] = useState(false);
	const setBusy = (value: boolean) => {
		writing.current = value;
		setBusyState(value);
		onBusyChange?.(value);
	};
	const names = new Map(routines.map((routine) => [routine._id, routine.name]));
	const shown = draft?.ids ?? live?.routineIds ?? [];
	const next = draft?.next ?? live?.nextIndex ?? 0;
	const full = shown.length >= MAX_ROTATION_LENGTH;
	// A draft exists only while it differs from the rotation it started from.
	const dirty = draft !== null;
	useEffect(() => {
		onDirtyChange?.(dirty);
	}, [dirty, onDirtyChange]);
	/** Edits the draft, taking one from the live rotation on the first edit. */
	const edit = (
		change: (
			ids: readonly Id<"routines">[],
			next: number,
		) => {
			ids: readonly Id<"routines">[];
			next: number;
		},
	) => {
		if (writing.current) return;
		setDraft((current) => {
			const from = current ?? {
				ids: live?.routineIds ?? [],
				next: live?.nextIndex ?? 0,
				base: live,
			};
			const changed = { ...from, ...change(from.ids, from.next) };
			// Back where it started: drop the draft and follow the live rotation.
			return sameAsBase(changed) ? null : changed;
		});
	};

	async function write(ids: readonly Id<"routines">[], nextIndex: number) {
		if (writing.current) return;
		if (!onlineNow.current) {
			toast.error(t.training.onlineRequired);
			return;
		}
		setBusy(true);
		try {
			await save({
				routineIds: [...ids],
				nextIndex: ids.length ? nextIndex : 0,
				base: draft ? draft.base : live,
			});
			setBusy(false);
			onClose();
		} catch (error) {
			setBusy(false);
			toast.error(errorMessage(error, copy.saveError));
			// Changed or cleared elsewhere: follow the live rotation again.
			if (isStale(error)) setDraft(null);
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
				onPress: () => void write(shown, next),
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
							edit((ids, at) => moveEntry(ids, at, index, to));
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
						if (index !== next)
							actions.push({
								key: "next",
								label: copy.makeNext,
								systemImage: "flag",
								swipe: false,
								onPress: () => edit((ids) => ({ ids, next: index })),
							});
						actions.push({
							key: "remove",
							label: copy.remove,
							systemImage: "minus.circle",
							destructive: true,
							fullSwipe: false,
							onPress: () => edit((ids, at) => removeEntry(ids, at, index)),
						});
						return (
							<InsetRow
								// biome-ignore lint/suspicious/noArrayIndexKey: repeats are allowed, so the position is part of the identity.
								key={`${index}:${id}`}
								id={`${index}:${id}`}
								title={`${index + 1}. ${name}`}
								secondary={index === next ? copy.next : undefined}
								actions={busy ? undefined : actions}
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
				<InsetList
					compact
					header={copy.add}
					footer={
						full ? fmt(copy.full, { max: MAX_ROTATION_LENGTH }) : undefined
					}
				>
					{routines.map((routine) => (
						<InsetRow
							key={routine._id}
							id={routine._id}
							title={routine.name}
							// Full: the rows stay as a list, but are not buttons; the footer says why.
							value={full ? undefined : "+"}
							accessibilityLabel={
								full ? undefined : fmt(copy.addFor, { name: routine.name })
							}
							onPress={
								busy || full
									? undefined
									: () =>
											edit((ids, at) => ({
												ids:
													ids.length >= MAX_ROTATION_LENGTH
														? ids
														: [...ids, routine._id],
												next: at,
											}))
							}
						/>
					))}
				</InsetList>
			)}
			{live ? (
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

function isStale(error: unknown) {
	const { code } = parseConvexError(error);
	return code === "operationConflict" || code === "recordDeleted";
}
