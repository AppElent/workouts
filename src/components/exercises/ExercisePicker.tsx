import { filterExercises } from "@foundry/core";
import type { Exercise } from "@foundry/core/exercises";
import { useMemo, useState } from "react";
import { useExercises } from "#/lib/exercises";
import { useMessages } from "#/lib/i18n";

/** A searchable list of every exercise; `onSelect` receives the pick. */
export function ExercisePicker({
	onSelect,
	autoFocus = false,
}: {
	onSelect: (exercise: Exercise) => void;
	autoFocus?: boolean;
}) {
	const { session, exercise: exerciseCopy } = useMessages();
	const copy = session.picker;
	const exercises = useExercises();
	const [query, setQuery] = useState("");
	const matches = useMemo(
		() => filterExercises(exercises, { query }),
		[exercises, query],
	);

	return (
		<div className="flex flex-col">
			<div className="border-b border-border p-3">
				<input
					// biome-ignore lint/a11y/noAutofocus: the picker opens to search
					autoFocus={autoFocus}
					type="search"
					aria-label={copy.search}
					placeholder={copy.placeholder}
					value={query}
					onChange={(event) => setQuery(event.target.value)}
					className="h-9 w-full rounded-md border border-border bg-surface-2 px-3 text-sm text-text placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-accent-ink"
				/>
			</div>
			<div className="max-h-72 divide-y divide-border overflow-y-auto">
				{matches.map((exercise) => (
					<button
						key={exercise._id}
						type="button"
						onClick={() => onSelect(exercise)}
						className="flex w-full items-center justify-between px-4 py-3 text-left transition-colors hover:bg-text/5"
					>
						<span className="text-sm text-text">{exercise.name}</span>
						<span className="ml-2 text-xs text-text-muted">
							{exerciseCopy.equipment[exercise.equipment]}
						</span>
					</button>
				))}
				{matches.length === 0 && (
					<p className="px-4 py-6 text-center text-sm text-text-muted">
						{copy.empty}
					</p>
				)}
			</div>
		</div>
	);
}
