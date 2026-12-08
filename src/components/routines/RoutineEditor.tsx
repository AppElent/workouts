import type { api } from "@convex/_generated/api";
import type { Doc } from "@convex/_generated/dataModel";
import {
	countStep,
	isTimedExercise,
	SET_LIMITS,
	TIMED_DEFAULT_SECONDS,
	timedLookup,
} from "@foundry/core";
import type { FunctionReturnType } from "convex/server";
import { Plus, X } from "lucide-react";
import { useMemo, useState } from "react";
import { ExercisePicker } from "#/components/exercises/ExercisePicker";
import { Stepper } from "#/components/ui/Stepper";
import { useConvexErrorMessage } from "#/lib/convexError";
import { useExercises } from "#/lib/exercises";
import { fmt, useMessages } from "#/lib/i18n";

export type RoutineWithNames = FunctionReturnType<
	typeof api.routines.list
>[number];
export type RoutinePayload = Pick<Doc<"routines">, "name" | "exercises">;

type Entry = Doc<"routines">["exercises"][number] & { name: string };

export function RoutineEditor({
	initial,
	submitLabel,
	onSubmit,
	onCancel,
}: {
	initial?: RoutineWithNames;
	submitLabel: string;
	onSubmit: (payload: RoutinePayload) => Promise<unknown>;
	onCancel?: () => void;
}) {
	const errorMessage = useConvexErrorMessage();
	const t = useMessages().routines;
	const exercises = useExercises();
	const isTimed = useMemo(() => timedLookup(exercises), [exercises]);
	const [name, setName] = useState(initial?.name ?? "");
	const [entries, setEntries] = useState<Entry[]>(
		() =>
			initial?.exercises.map(({ exerciseName, ...exercise }) => ({
				...exercise,
				name: exerciseName,
			})) ?? [],
	);
	const [picking, setPicking] = useState(false);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	function updateEntry(index: number, patch: Partial<Entry>) {
		setEntries((prev) =>
			prev.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)),
		);
	}

	const canSave = name.trim().length > 0 && entries.length > 0 && !saving;

	async function handleSubmit(event: React.FormEvent) {
		event.preventDefault();
		if (!canSave) return;
		setSaving(true);
		setError(null);
		try {
			await onSubmit({
				name: name.trim(),
				exercises: entries.map(({ name: _name, ...exercise }) => exercise),
			});
		} catch (err) {
			setError(errorMessage(err, t.editor.saveFailed));
		} finally {
			setSaving(false);
		}
	}

	return (
		<form
			onSubmit={(event) => void handleSubmit(event)}
			className="flex flex-col gap-4"
		>
			<input
				type="text"
				aria-label={t.editor.name}
				placeholder={t.editor.namePlaceholder}
				value={name}
				onChange={(event) => setName(event.target.value)}
				className="h-9 rounded-md border border-border bg-surface-2 px-3 text-sm text-text placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-accent-ink"
			/>

			{entries.map((entry, index) => (
				<div
					key={entry.exerciseId}
					className="flex flex-col gap-2.5 rounded-xl border border-border bg-surface-2 p-4"
				>
					<div className="flex items-center justify-between">
						<span className="text-sm font-medium text-text">{entry.name}</span>
						<button
							type="button"
							onClick={() =>
								setEntries((prev) => prev.filter((_, i) => i !== index))
							}
							aria-label={fmt(t.editor.remove, { name: entry.name })}
							className="p-1 text-text-muted transition-colors hover:text-danger"
						>
							<X size={14} />
						</button>
					</div>
					<Stepper
						label={t.editor.sets}
						value={entry.defaultSets}
						onChange={(value) => updateEntry(index, { defaultSets: value })}
						min={SET_LIMITS.plannedSets.min}
						max={SET_LIMITS.plannedSets.max}
					/>
					<Stepper
						label={isTimed(entry.exerciseId) ? t.editor.seconds : t.editor.reps}
						value={entry.defaultReps}
						onChange={(value) => updateEntry(index, { defaultReps: value })}
						min={SET_LIMITS.plannedReps.min}
						max={SET_LIMITS.plannedReps.max}
						step={countStep(isTimed(entry.exerciseId))}
					/>
					<Stepper
						label={t.editor.weight}
						value={entry.defaultWeight ?? 0}
						onChange={(value) =>
							updateEntry(index, {
								defaultWeight: value === 0 ? undefined : value,
							})
						}
						min={SET_LIMITS.plannedWeight.min}
						max={SET_LIMITS.plannedWeight.max}
						step={2.5}
						unit="kg"
					/>
				</div>
			))}

			{picking ? (
				<div className="overflow-hidden rounded-lg border border-border">
					<ExercisePicker
						autoFocus
						onSelect={(exercise) => {
							setEntries((prev) =>
								prev.some((entry) => entry.exerciseId === exercise._id)
									? prev
									: [
											...prev,
											{
												exerciseId: exercise._id,
												name: exercise.name,
												defaultSets: 3,
												defaultReps: isTimedExercise(exercise)
													? TIMED_DEFAULT_SECONDS
													: 8,
											},
										],
							);
							setPicking(false);
						}}
					/>
				</div>
			) : (
				<button
					type="button"
					onClick={() => setPicking(true)}
					className="flex items-center gap-2 text-sm text-accent-ink hover:underline focus-visible:underline"
				>
					<Plus size={14} />
					{t.editor.addExercise}
				</button>
			)}

			{error && <p className="text-sm text-danger">{error}</p>}

			<div className="flex justify-end gap-3">
				{onCancel && (
					<button
						type="button"
						onClick={onCancel}
						className="rounded-full border border-border px-5 py-2 text-sm text-text-muted hover:text-text"
					>
						{t.cancel}
					</button>
				)}
				<button
					type="submit"
					disabled={!canSave}
					className="rounded-full bg-accent-fill px-5 py-2 text-sm font-bold text-on-accent transition-colors hover:bg-accent-pressed disabled:bg-disabled-fill disabled:text-on-disabled"
				>
					{submitLabel}
				</button>
			</div>
		</form>
	);
}
