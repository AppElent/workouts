import { api } from "@convex/_generated/api";
import type { Doc } from "@convex/_generated/dataModel";
import { countStep, SET_LIMITS, SET_TYPES, type SetType } from "@foundry/core";
import { useMutation } from "convex/react";
import { Copy, Minus, Plus, Trash2, X } from "lucide-react";
import {
	type PointerEvent as ReactPointerEvent,
	useEffect,
	useRef,
	useState,
} from "react";
import { useConfirm } from "#/components/ui/confirm-dialog";
import { Modal, ModalTitle } from "#/components/ui/Modal";
import { useToast } from "#/components/ui/toast";
import { useConvexErrorMessage } from "#/lib/convexError";
import { fmt, useMessages } from "#/lib/i18n";

type Unit = Doc<"sets">["unit"];

interface Props {
	set: Doc<"sets"> | null;
	exerciseName: string;
	/** A hold: the count is seconds. */
	timed: boolean;
	weightStep: number;
	onClose: () => void;
	onRepeat: (set: Doc<"sets">) => void;
	busy: boolean;
	write: (action: () => Promise<unknown>) => Promise<boolean>;
}

interface Draft {
	weight: number;
	reps: number;
	rpe: number | undefined;
	setType: SetType;
	unit: Unit;
}

const TYPE_COLOR: Record<SetType, string> = {
	warmup: "var(--text-muted)",
	working: "var(--accent-ink)",
	drop: "var(--warn)",
	failure: "var(--danger)",
};

const RPE_OPTIONS = Array.from(
	{
		length: (SET_LIMITS.rpe.max - SET_LIMITS.rpe.min) / SET_LIMITS.rpe.step + 1,
	},
	(_, i) => SET_LIMITS.rpe.min + i * SET_LIMITS.rpe.step,
);

const DRAG_DISMISS_THRESHOLD = 120;

function toDraft(set: Doc<"sets">): Draft {
	return {
		weight: set.weight,
		reps: set.reps,
		rpe: set.rpe,
		setType: set.setType,
		unit: set.unit,
	};
}

function isDirty(set: Doc<"sets">, d: Draft) {
	return (
		set.weight !== d.weight ||
		set.reps !== d.reps ||
		set.rpe !== d.rpe ||
		set.setType !== d.setType ||
		set.unit !== d.unit
	);
}

export function SetEditSheet({
	set,
	exerciseName,
	timed,
	weightStep,
	onClose,
	onRepeat,
	busy,
	write,
}: Props) {
	const { session, exercise } = useMessages();
	const copy = session.sheet;
	const setTypes = exercise.history.setType;
	const toast = useToast();
	const errorMessage = useConvexErrorMessage();
	const confirm = useConfirm();
	const updateSet = useMutation(api.sets.update);
	const removeSet = useMutation(api.sets.remove);

	const [draft, setDraft] = useState<Draft | null>(null);
	const [confirmingDiscard, setConfirmingDiscard] = useState(false);
	const [dragY, setDragY] = useState(0);
	const [dragging, setDragging] = useState(false);
	const dragStartRef = useRef<{ y: number; t: number } | null>(null);
	const lastMoveRef = useRef<{ y: number; t: number } | null>(null);
	const panelRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (set) {
			setDraft(toDraft(set));
			setConfirmingDiscard(false);
			setDragY(0);
		}
	}, [set]);

	const dirty = !!set && !!draft && isDirty(set, draft);

	const requestClose = () => {
		if (busy) return;
		if (dirty) {
			setConfirmingDiscard(true);
			return;
		}
		onClose();
	};

	// Disable the browser's pull-to-refresh while open so a near-miss on the
	// drag handle can't reload the page.
	useEffect(() => {
		if (!set) return;
		const html = document.documentElement;
		const previous = html.style.overscrollBehaviorY;
		html.style.overscrollBehaviorY = "contain";
		return () => {
			html.style.overscrollBehaviorY = previous;
		};
	}, [set]);

	if (!set || !draft) return null;

	const inc = weightStep;
	const weightJumps = [-inc * 4, -inc * 2, +inc * 2, +inc * 4];
	// A hold's seconds move in fives; reps move one at a time.
	const repsJumps = timed ? [-10, -5, +5, +10] : [-2, -1, +1, +2];

	const update = (patch: Partial<Draft>) =>
		setDraft((d) => (d && !busy ? { ...d, ...patch } : d));

	const handleSave = async () => {
		if (!set || !draft || busy) return;
		try {
			const saved = await write(() =>
				updateSet({
					id: set._id,
					weight: draft.weight,
					reps: draft.reps,
					rpe: draft.rpe ?? null,
					setType: draft.setType,
					unit: draft.unit,
				}),
			);
			if (saved) onClose();
		} catch (error) {
			toast.error(copy.saveFailed, errorMessage(error, copy.saveFailedHint));
		}
	};

	const handleDelete = async () => {
		if (
			busy ||
			!(await confirm({
				title: copy.deleteTitle,
				confirmLabel: copy.deleteConfirm,
				destructive: true,
			}))
		)
			return;
		try {
			if (await write(() => removeSet({ id: set._id }))) onClose();
		} catch (error) {
			toast.error(copy.deleteFailed, errorMessage(error, session.tryAgain));
		}
	};

	const handleDuplicate = async () => {
		if (busy) return;
		if (
			dirty &&
			!(await confirm({
				title: copy.discardTitle,
				confirmLabel: copy.discard,
				destructive: true,
			}))
		)
			return;
		onRepeat(set);
		onClose();
	};

	const onDragStart = (e: ReactPointerEvent<HTMLDivElement>) => {
		if (typeof window === "undefined") return;
		if (!window.matchMedia("(max-width: 639px)").matches) return;
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		const now = performance.now();
		dragStartRef.current = { y: e.clientY, t: now };
		lastMoveRef.current = { y: e.clientY, t: now };
		setDragging(true);
	};

	const onDragMove = (e: ReactPointerEvent<HTMLDivElement>) => {
		if (!dragging || !dragStartRef.current) return;
		const dy = Math.max(0, e.clientY - dragStartRef.current.y);
		setDragY(dy);
		lastMoveRef.current = { y: e.clientY, t: performance.now() };
	};

	const onDragEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
		if (!dragging || !dragStartRef.current) return;
		(e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
		const start = dragStartRef.current;
		const last = lastMoveRef.current ?? start;
		const dy = Math.max(0, last.y - start.y);
		const dt = Math.max(1, last.t - start.t);
		const velocity = dy / dt;
		setDragging(false);
		dragStartRef.current = null;
		lastMoveRef.current = null;
		if (dy > DRAG_DISMISS_THRESHOLD || velocity > 0.5) {
			setDragY(0);
			requestClose();
		} else {
			setDragY(0);
		}
	};

	const backdropOpacity = Math.max(0, 1 - dragY / 400);

	return (
		<Modal
			open
			onOpenChange={(next) => !next && requestClose()}
			className="p-4"
			panelRef={panelRef}
			backdropStyle={{ opacity: backdropOpacity }}
			panelStyle={{
				transform: dragY > 0 ? `translateY(${dragY}px)` : undefined,
				transition: dragging
					? "none"
					: "transform 200ms cubic-bezier(0.4, 0, 0.2, 1)",
				touchAction: dragging ? "none" : undefined,
			}}
		>
			<div
				onPointerDown={onDragStart}
				onPointerMove={onDragMove}
				onPointerUp={onDragEnd}
				onPointerCancel={onDragEnd}
				className="sm:hidden -mx-4 -mt-4 px-4 pt-3 pb-2 cursor-grab active:cursor-grabbing"
				style={{ touchAction: "none" }}
			>
				<div className="mx-auto w-9 h-1 rounded-full bg-border-strong" />
			</div>

			<div
				onPointerDown={onDragStart}
				onPointerMove={onDragMove}
				onPointerUp={onDragEnd}
				onPointerCancel={onDragEnd}
				className="flex items-baseline justify-between mb-4 sm:cursor-default"
				style={{ touchAction: "pan-y" }}
			>
				<div>
					<ModalTitle className="text-micro font-bold uppercase tracking-[0.1em] text-accent-ink">
						{fmt(copy.title, { number: set.setNumber })}
					</ModalTitle>
					<div className="text-base font-bold text-text mt-0.5">
						{exerciseName}
					</div>
				</div>
				<button
					type="button"
					onClick={requestClose}
					onPointerDown={(e) => e.stopPropagation()}
					className="p-1.5 text-text-muted hover:text-text transition-colors"
					aria-label={copy.close}
				>
					<X size={20} />
				</button>
			</div>

			<div className="mb-3.5">
				<div className="flex items-baseline justify-between mb-1.5">
					<span className="text-micro font-bold uppercase tracking-[0.1em] text-text-muted">
						{fmt(copy.weight, { unit: draft.unit })}
					</span>
					<span className="text-micro uppercase tracking-[0.05em] text-text-faint">
						{fmt(copy.step, { step: inc })}
					</span>
				</div>
				<BigStepper
					value={draft.weight}
					step={inc}
					min={SET_LIMITS.weight.min}
					max={SET_LIMITS.weight.max}
					quickJumps={weightJumps}
					decreaseLabel={copy.decrease}
					increaseLabel={copy.increase}
					onChange={(v) => update({ weight: v })}
				/>
			</div>

			<div className="mb-3.5">
				<div className="text-micro font-bold uppercase tracking-[0.1em] text-text-muted mb-1.5">
					{timed ? copy.seconds : copy.reps}
				</div>
				<BigStepper
					value={draft.reps}
					step={countStep(timed)}
					min={SET_LIMITS.reps.min}
					max={SET_LIMITS.reps.max}
					quickJumps={repsJumps}
					decreaseLabel={copy.decrease}
					increaseLabel={copy.increase}
					onChange={(v) => update({ reps: v })}
				/>
			</div>

			<div className="mb-3.5">
				<div className="text-micro font-bold uppercase tracking-[0.1em] text-text-muted mb-1.5">
					RPE
				</div>
				<div className="grid grid-cols-10 gap-1">
					{RPE_OPTIONS.map((v) => {
						const sel = draft.rpe === v;
						return (
							<button
								key={v}
								type="button"
								onClick={() => update({ rpe: v })}
								className={[
									"h-9 rounded-lg text-xs font-semibold border transition-colors",
									sel
										? "bg-accent-dim text-accent-ink border-accent-ink/40"
										: "bg-surface-2 text-text-muted border-border",
								].join(" ")}
							>
								{v}
							</button>
						);
					})}
				</div>
			</div>

			<div className="mb-4">
				<div className="text-micro font-bold uppercase tracking-[0.1em] text-text-muted mb-1.5">
					{copy.type}
				</div>
				<div className="grid grid-flow-col auto-cols-fr gap-1">
					{SET_TYPES.map((type) => {
						const sel = draft.setType === type;
						const color = TYPE_COLOR[type];
						return (
							<button
								key={type}
								type="button"
								onClick={() => update({ setType: type })}
								className="h-10 rounded-lg text-eyebrow font-semibold border transition-colors"
								style={{
									background: sel
										? `color-mix(in srgb, ${color} 13%, transparent)`
										: "var(--surface-2)",
									color: sel ? color : "var(--text-muted)",
									borderColor: sel
										? `color-mix(in srgb, ${color} 33%, transparent)`
										: "var(--border)",
								}}
							>
								{setTypes[type]}
							</button>
						);
					})}
				</div>
			</div>

			{confirmingDiscard ? (
				<div className="flex items-center justify-between gap-2 p-3 rounded-lg bg-surface-2 border border-border">
					<span className="text-xs text-text">{copy.discardPrompt}</span>
					<div className="flex gap-2">
						<button
							type="button"
							onClick={() => setConfirmingDiscard(false)}
							className="px-3 py-1.5 rounded-md text-xs font-semibold text-text-muted hover:text-text transition-colors"
						>
							{copy.keepEditing}
						</button>
						<button
							type="button"
							onClick={() => {
								setConfirmingDiscard(false);
								onClose();
							}}
							className="px-3 py-1.5 rounded-md bg-danger-soft text-danger text-xs font-semibold"
						>
							{copy.discard}
						</button>
					</div>
				</div>
			) : (
				<div className="flex gap-2">
					<button
						type="button"
						onClick={() => void handleDelete()}
						className="flex items-center gap-1.5 px-3.5 py-3 rounded-lg bg-danger-soft text-danger text-label font-semibold"
					>
						<Trash2 size={14} />
						{copy.delete}
					</button>
					<button
						type="button"
						onClick={() => void handleDuplicate()}
						className="flex items-center gap-1.5 px-3.5 py-3 rounded-lg bg-surface-2 text-text text-label font-semibold border border-border"
					>
						<Copy size={14} />
						{copy.repeat}
					</button>
					<button
						type="button"
						onClick={() => void handleSave()}
						disabled={!dirty || busy}
						className="flex-1 px-4 py-3 rounded-lg bg-accent-fill text-on-accent text-label font-bold disabled:bg-disabled-fill disabled:text-on-disabled disabled:cursor-not-allowed"
					>
						{copy.save}
					</button>
				</div>
			)}
		</Modal>
	);
}

interface BigStepperProps {
	value: number;
	step: number;
	min: number;
	max: number;
	quickJumps: number[];
	onChange: (v: number) => void;
	decreaseLabel: string;
	increaseLabel: string;
}

function BigStepper({
	value,
	step,
	min,
	max,
	quickJumps,
	onChange,
	decreaseLabel,
	increaseLabel,
}: BigStepperProps) {
	const clamp = (v: number) => Math.min(max, Math.max(min, +v.toFixed(2)));
	return (
		<div>
			<div className="flex items-center bg-surface-2 border border-border rounded-2xl h-16 overflow-hidden">
				<button
					type="button"
					onClick={() => onChange(clamp(value - step))}
					className="w-16 h-full grid place-items-center text-text active:bg-text/5"
					aria-label={decreaseLabel}
				>
					<Minus size={22} strokeWidth={2.5} />
				</button>
				<div className="flex-1 h-full grid place-items-center text-3xl font-extrabold text-text tabular-nums tracking-tight">
					{value}
				</div>
				<button
					type="button"
					onClick={() => onChange(clamp(value + step))}
					className="w-16 h-full grid place-items-center text-text active:bg-text/5"
					aria-label={increaseLabel}
				>
					<Plus size={22} strokeWidth={2.5} />
				</button>
			</div>
			<div className="flex gap-1.5 mt-2">
				{quickJumps.map((j) => (
					<button
						key={j}
						type="button"
						onClick={() => onChange(clamp(value + j))}
						className={[
							"flex-1 h-8 rounded-lg text-xs font-bold tabular-nums bg-surface-2 border border-border",
							j > 0 ? "text-accent-ink" : "text-text-muted",
						].join(" ")}
					>
						{j > 0 ? `+${j}` : j}
					</button>
				))}
			</div>
		</div>
	);
}
