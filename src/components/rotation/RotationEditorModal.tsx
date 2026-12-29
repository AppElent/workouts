/**
 * The rotation editor on the web (APP-2210; the phone's from APP-1224,
 * `designs/app/rotation_final.md`): the person's routines in the order they
 * train them, repeats allowed, and which one is next. `rotation.save`
 * replaces the whole rotation, so the editor holds the list and sends it back
 * complete; an empty list clears it.
 *
 * Until the first edit the editor follows the live rotation, so a finish or a
 * skip elsewhere shows up. The first edit takes a draft and remembers the
 * rotation it started from; the server refuses the save when that has changed
 * since, and the editor then drops the draft and follows the live one again.
 */
import { api } from "@convex/_generated/api";
import type { Doc, Id } from "@convex/_generated/dataModel";
import {
	appendEntry,
	MAX_ROTATION_LENGTH,
	moveEntry,
	parseConvexError,
	type RotationBase,
	type RotationEdit,
	removeEntry,
	sameAsBase,
} from "@foundry/core";
import { useConvexConnectionState, useMutation, useQuery } from "convex/react";
import { ArrowDown, ArrowUp, Flag, Plus, X } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "#/components/ui/button";
import { useConfirm } from "#/components/ui/confirm-dialog";
import { Modal, ModalHeader } from "#/components/ui/Modal";
import { useToast } from "#/components/ui/toast";
import { useConvexErrorMessage } from "#/lib/convexError";
import { fmt, useMessages } from "#/lib/i18n";
import type { Rotation } from "./rotationFormat";

type RoutineId = Id<"routines">;
type Base = RotationBase<RoutineId>;
type Draft = RotationEdit<RoutineId> & { base: Base };

export function RotationEditorModal({
	open,
	onClose,
}: {
	open: boolean;
	onClose: () => void;
}) {
	const copy = useMessages().rotation;
	const rotation = useQuery(api.rotation.get, open ? {} : "skip");
	const routines = useQuery(api.routines.list, open ? {} : "skip");
	// Each opening starts from the live rotation: the form remounts.
	const [opening, setOpening] = useState(0);
	const dirty = useRef(false);
	const busy = useRef(false);
	const confirm = useConfirm();

	async function requestClose() {
		if (busy.current) return;
		if (
			dirty.current &&
			!(await confirm({
				title: copy.discardTitle,
				description: copy.discardMessage,
				confirmLabel: copy.discard,
				cancelLabel: copy.keepEditing,
				destructive: true,
			}))
		)
			return;
		close();
	}
	function close() {
		dirty.current = false;
		setOpening((value) => value + 1);
		onClose();
	}

	return (
		<Modal
			open={open}
			onOpenChange={(next) => !next && void requestClose()}
			className="sm:max-w-lg"
		>
			<ModalHeader title={copy.title} />
			<div className="p-5">
				{rotation === undefined || routines === undefined ? (
					<div aria-busy="true" className="flex flex-col gap-2">
						{[0, 1, 2].map((row) => (
							<div
								key={row}
								className="h-11 animate-pulse rounded-lg bg-surface-2"
							/>
						))}
					</div>
				) : (
					<RotationEditorForm
						key={opening}
						rotation={rotation}
						routines={routines}
						onCancel={() => void requestClose()}
						onSaved={close}
						onDirtyChange={(value) => {
							dirty.current = value;
						}}
						onBusyChange={(value) => {
							busy.current = value;
						}}
					/>
				)}
			</div>
		</Modal>
	);
}

export function RotationEditorForm({
	rotation,
	routines,
	onCancel,
	onSaved,
	onDirtyChange,
	onBusyChange,
}: {
	rotation: Rotation | null;
	routines: Doc<"routines">[];
	onCancel: () => void;
	onSaved: () => void;
	onDirtyChange: (dirty: boolean) => void;
	onBusyChange: (busy: boolean) => void;
}) {
	const copy = useMessages().rotation;
	const errorMessage = useConvexErrorMessage();
	const toast = useToast();
	const confirm = useConfirm();
	const online = useConvexConnectionState().isWebSocketConnected;
	const save = useMutation(api.rotation.save);
	const live: Base = rotation
		? { routineIds: rotation.routineIds, nextIndex: rotation.nextIndex }
		: null;
	const [draft, setDraftState] = useState<Draft | null>(null);
	const setDraft = (value: Draft | null) => {
		setDraftState(value);
		onDirtyChange(value !== null);
	};
	const writing = useRef(false);
	const [busy, setBusyState] = useState(false);
	const setBusy = (value: boolean) => {
		writing.current = value;
		setBusyState(value);
		onBusyChange(value);
	};
	const names = new Map(routines.map((routine) => [routine._id, routine.name]));
	const shown = draft?.ids ?? live?.routineIds ?? [];
	const next = draft?.next ?? live?.nextIndex ?? 0;
	// A draft exists only while it differs from the rotation it started from.
	const dirty = draft !== null;

	/** Edits the draft, taking one from the live rotation on the first edit. */
	function edit(
		change: (
			ids: readonly RoutineId[],
			next: number,
		) => RotationEdit<RoutineId>,
	) {
		if (writing.current) return;
		const from = draft ?? {
			ids: live?.routineIds ?? [],
			next: live?.nextIndex ?? 0,
			base: live,
		};
		const changed = { ...from, ...change(from.ids, from.next) };
		// Back where it started: drop the draft and follow the live rotation.
		setDraft(sameAsBase(changed) ? null : changed);
	}

	async function write(ids: readonly RoutineId[], nextIndex: number) {
		if (writing.current || !online) return;
		setBusy(true);
		try {
			await save({
				routineIds: [...ids],
				nextIndex: ids.length ? nextIndex : 0,
				base: draft ? draft.base : live,
			});
			setBusy(false);
			onDirtyChange(false);
			onSaved();
		} catch (error) {
			setBusy(false);
			if (isStale(error)) {
				// Changed or cleared elsewhere: follow the live rotation again.
				setDraft(null);
				toast.error(copy.saveFailed, copy.changedElsewhere);
			} else toast.error(copy.saveFailed, errorMessage(error, copy.tryAgain));
		}
	}
	async function clear() {
		if (
			await confirm({
				title: copy.clearTitle,
				description: copy.clearMessage,
				confirmLabel: copy.clear,
				cancelLabel: copy.cancel,
				destructive: true,
			})
		)
			await write([], 0);
	}

	const full = shown.length >= MAX_ROTATION_LENGTH;
	return (
		<div className="flex flex-col gap-5">
			<section aria-labelledby="rotation-order">
				<h3
					id="rotation-order"
					className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-muted"
				>
					{copy.order}
				</h3>
				{shown.length === 0 ? (
					<p className="text-sm text-text-muted">{copy.orderEmpty}</p>
				) : (
					<ol className="divide-y divide-border rounded-lg border border-border">
						{shown.map((id, index) => {
							// A routine deleted elsewhere is pruned server-side; until the
							// list catches up it has no name here.
							const name = names.get(id) ?? "…";
							const move = (to: number) =>
								edit((ids, at) => moveEntry(ids, at, index, to));
							return (
								<li
									// biome-ignore lint/suspicious/noArrayIndexKey: repeats are allowed, so the position is part of the identity.
									key={`${index}:${id}`}
									className="flex items-center gap-1 py-1.5 pr-1.5 pl-3"
								>
									<div className="min-w-0 flex-1">
										<p className="truncate text-[15px] text-text">
											{`${index + 1}. ${name}`}
										</p>
										{index === next && (
											<p className="text-xs font-semibold text-accent-ink">
												{copy.next}
											</p>
										)}
									</div>
									<RowButton
										label={fmt(copy.moveUp, { name })}
										disabled={busy || index === 0}
										onClick={() => move(index - 1)}
									>
										<ArrowUp size={16} />
									</RowButton>
									<RowButton
										label={fmt(copy.moveDown, { name })}
										disabled={busy || index === shown.length - 1}
										onClick={() => move(index + 1)}
									>
										<ArrowDown size={16} />
									</RowButton>
									<RowButton
										label={fmt(copy.makeNext, { name })}
										disabled={busy || index === next}
										onClick={() => edit((ids) => ({ ids, next: index }))}
									>
										<Flag size={16} />
									</RowButton>
									<RowButton
										label={fmt(copy.remove, { name })}
										disabled={busy}
										onClick={() =>
											edit((ids, at) => removeEntry(ids, at, index))
										}
									>
										<X size={16} />
									</RowButton>
								</li>
							);
						})}
					</ol>
				)}
				{shown.length > 0 && (
					<p className="mt-2 text-xs text-text-muted">{copy.help}</p>
				)}
			</section>

			<section aria-labelledby="rotation-add">
				<h3
					id="rotation-add"
					className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-muted"
				>
					{copy.add}
				</h3>
				{routines.length === 0 ? (
					<p className="text-sm text-text-muted">{copy.noRoutines}</p>
				) : (
					<>
						<ul className="divide-y divide-border rounded-lg border border-border">
							{routines.map((routine) => (
								<li key={routine._id}>
									<button
										type="button"
										disabled={busy || full}
										onClick={() =>
											edit((ids, at) => appendEntry(ids, at, routine._id))
										}
										aria-label={fmt(copy.addFor, { name: routine.name })}
										className="flex h-11 w-full items-center gap-3 px-3 text-left text-[15px] text-text transition-colors hover:bg-surface-2 disabled:text-on-disabled"
									>
										<span className="min-w-0 flex-1 truncate">
											{routine.name}
										</span>
										<Plus
											size={16}
											aria-hidden="true"
											className="text-accent-ink"
										/>
									</button>
								</li>
							))}
						</ul>
						{full && (
							<p className="mt-2 text-xs text-text-muted">
								{fmt(copy.full, { count: MAX_ROTATION_LENGTH })}
							</p>
						)}
					</>
				)}
			</section>

			{!online && (
				<p role="status" className="text-xs text-warn">
					{copy.offline}
				</p>
			)}

			<div className="flex flex-wrap items-center gap-2">
				{live && (
					<Button
						variant="ghost"
						className="mr-auto text-danger hover:text-danger"
						disabled={busy || !online}
						onClick={() => void clear()}
					>
						{copy.clear}
					</Button>
				)}
				<Button
					variant="outline"
					className="ml-auto"
					disabled={busy}
					onClick={onCancel}
				>
					{copy.cancel}
				</Button>
				<Button
					loading={busy}
					disabled={!dirty || !online}
					onClick={() => void write(shown, next)}
				>
					{busy ? copy.saving : copy.save}
				</Button>
			</div>
		</div>
	);
}

function RowButton({
	label,
	disabled,
	onClick,
	children,
}: {
	label: string;
	disabled: boolean;
	onClick: () => void;
	children: React.ReactNode;
}) {
	return (
		<button
			type="button"
			aria-label={label}
			title={label}
			disabled={disabled}
			onClick={onClick}
			className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-surface-2 hover:text-text disabled:text-text-faint disabled:opacity-40"
		>
			{children}
		</button>
	);
}

function isStale(error: unknown) {
	const { code } = parseConvexError(error);
	return code === "operationConflict" || code === "recordDeleted";
}
