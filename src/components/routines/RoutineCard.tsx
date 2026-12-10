import { api } from "@convex/_generated/api";
import { plural, type TimedLookup } from "@foundry/core";
import { useMutation } from "convex/react";
import { Pencil, Play, Trash2 } from "lucide-react";
import { useState } from "react";
import { EditRoutineModal } from "#/components/routines/EditRoutineModal";
import type {
	RoutinePayload,
	RoutineWithNames,
} from "#/components/routines/RoutineEditor";
import { useStartRoutine } from "#/components/routines/useStartRoutine";
import { useToast } from "#/components/ui/toast";
import { useConvexErrorMessage } from "#/lib/convexError";
import { fmt, useI18n } from "#/lib/i18n";

interface Props {
	routine: RoutineWithNames;
	isTimed: TimedLookup;
}

export function RoutineCard({ routine, isTimed }: Props) {
	const { start, starting } = useStartRoutine();
	const toast = useToast();
	const errorMessage = useConvexErrorMessage();
	const { locale, messages } = useI18n();
	const t = messages.routines;
	const removeRoutine = useMutation(api.routines.remove);
	const updateRoutine = useMutation(api.routines.update);
	const [editing, setEditing] = useState(false);

	async function handleSave(payload: RoutinePayload) {
		await updateRoutine({ id: routine._id, ...payload });
		setEditing(false);
	}

	async function handleRemove() {
		try {
			await removeRoutine({ id: routine._id });
		} catch (error) {
			toast.error(t.deleteFailed, errorMessage(error, t.tryAgain));
		}
	}

	return (
		<div className="rounded-xl bg-surface border border-border p-5 flex flex-col gap-3">
			<div className="flex items-start justify-between gap-2">
				<div>
					<h3 className="text-base font-semibold text-text">{routine.name}</h3>
					<p className="text-xs text-text-muted mt-1">
						{plural(locale, routine.exercises.length, t.exerciseCount)}
					</p>
				</div>
				<div className="flex items-center gap-1">
					<button
						type="button"
						onClick={() => setEditing(true)}
						className="p-1.5 text-text-muted hover:text-text transition-colors"
						aria-label={t.edit}
					>
						<Pencil size={14} />
					</button>
					<button
						type="button"
						onClick={() => void handleRemove()}
						className="p-1.5 text-text-muted hover:text-danger transition-colors"
						aria-label={t.delete}
					>
						<Trash2 size={14} />
					</button>
				</div>
			</div>

			<div className="flex flex-wrap gap-1.5">
				{routine.exercises.slice(0, 4).map((ex) => (
					<span
						key={ex.exerciseId}
						className="text-micro px-2 py-0.5 rounded-full bg-surface-2 text-text-muted"
					>
						{ex.exerciseName} {ex.defaultSets}×{ex.defaultReps}
						{isTimed(ex.exerciseId) ? " s" : ""}
					</span>
				))}
				{routine.exercises.length > 4 && (
					<span className="text-micro text-text-muted">
						{fmt(t.more, { count: routine.exercises.length - 4 })}
					</span>
				)}
			</div>

			<button
				type="button"
				onClick={() => void start(routine._id)}
				disabled={starting}
				className="flex items-center justify-center gap-2 w-full py-2.5 rounded-lg bg-accent-fill text-on-accent text-sm font-bold hover:bg-accent-pressed transition-colors disabled:bg-disabled-fill disabled:text-on-disabled"
			>
				<Play size={14} />
				{starting ? t.starting : t.start}
			</button>

			<EditRoutineModal
				routine={routine}
				open={editing}
				onClose={() => setEditing(false)}
				onSave={handleSave}
			/>
		</div>
	);
}
