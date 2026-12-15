import { countStep, TIMED_DEFAULT_SECONDS, timedLookup } from "@foundry/core";
import type { Exercise, ExerciseId } from "@foundry/core/exercises";
/**
 * Build or change a routine: one screen that starts empty or starts full.
 *
 * `routines.update` replaces the whole `exercises` array rather than patching
 * it, so the editor holds the entire list in state and sends it back complete.
 *
 * A weight of 0 is stored as "no default weight" (`undefined`): 0 is a
 * legitimate load for a bodyweight movement, while "unset" means the session
 * should ask.
 */
import { useMutation } from "convex/react";
import { useMemo, useState } from "react";
import { StyleSheet, Switch, View } from "react-native";
import { api, type Id } from "../../../convex/api";
import { useExercises } from "../../../data/exercises";
import { useRoutines } from "../../../data/session-data";
import { useI18n } from "../../../i18n";
import { spacing, useTokens } from "../../../theme";
import {
	AddRow,
	FormScreen,
	FormSection,
	FormTextField,
	StepperField,
	TextAction,
} from "../../../ui/form";
import { AppText } from "../../../ui/text";
import { useToast } from "../../../ui/toast";
import { useWriteFailureMessage } from "../../../ui/use-screen-write";
import { EditorStatus } from "../components/editor-status";
import { ExercisePicker } from "../exercises/exercise-picker";

type Entry = {
	exerciseId: ExerciseId;
	name: string;
	defaultSets: number;
	defaultReps: number;
	defaultWeight: number;
};

/** `routines.list`'s doc, with each entry's `exerciseName` resolved server-side. */
type RoutineWithNames = NonNullable<ReturnType<typeof useRoutines>>[number];

/** Omit `routineId` to create a new routine; pass one to edit it in place. */
export function RoutineEditorScreen({
	routineId,
	onClose,
}: {
	routineId?: Id<"routines">;
	onClose: () => void;
}) {
	const copy = useI18n().t.workoutTools.routineEditor;
	const routines = useRoutines();
	const exercises = useExercises();
	const routine = routineId
		? routines?.find((candidate) => candidate._id === routineId)
		: null;
	if (routineId && routines === undefined)
		return <EditorStatus label={copy.loading} />;
	if (routineId && !routine) return <EditorStatus label={copy.notFound} />;
	return (
		<RoutineEditorForm
			routine={routine ?? null}
			exercises={exercises}
			onClose={onClose}
		/>
	);
}

function RoutineEditorForm({
	routine,
	exercises,
	onClose,
}: {
	routine: RoutineWithNames | null;
	exercises: Exercise[];
	onClose: () => void;
}) {
	const errorMessage = useWriteFailureMessage();
	const toast = useToast();
	const copy = useI18n().t.workoutTools.routineEditor;
	const createRoutine = useMutation(api.routines.create);
	const updateRoutine = useMutation(api.routines.update);

	const isTimed = useMemo(() => timedLookup(exercises), [exercises]);
	const [name, setName] = useState(routine?.name ?? "");
	const [entries, setEntries] = useState<Entry[]>(
		() =>
			routine?.exercises.map((e) => ({
				exerciseId: e.exerciseId,
				name: e.exerciseName,
				defaultSets: e.defaultSets,
				defaultReps: e.defaultReps,
				defaultWeight: e.defaultWeight ?? 0,
			})) ?? [],
	);
	// Absent means on (APP-1223); only `false` is stored.
	const [suggestions, setSuggestions] = useState(
		routine?.loadSuggestions !== false,
	);
	const colors = useTokens();
	const [picking, setPicking] = useState(false);
	const [busy, setBusy] = useState(false);

	const patch = (index: number, changes: Partial<Entry>) => {
		setEntries((prev) =>
			prev.map((e, i) => (i === index ? { ...e, ...changes } : e)),
		);
	};

	const submit = async () => {
		const trimmed = name.trim();
		if (trimmed === "" || entries.length === 0 || busy) return;

		const payload = entries.map((e) => ({
			exerciseId: e.exerciseId,
			defaultSets: e.defaultSets,
			defaultReps: e.defaultReps,
			defaultWeight: e.defaultWeight > 0 ? e.defaultWeight : undefined,
		}));

		setBusy(true);
		try {
			if (routine) {
				await updateRoutine({
					id: routine._id,
					name: trimmed,
					exercises: payload,
					loadSuggestions: suggestions,
				});
			} else {
				await createRoutine({
					name: trimmed,
					exercises: payload,
					...(suggestions ? {} : { loadSuggestions: false }),
				});
			}
			onClose();
		} catch (error) {
			// Input is kept on failure — the sheet stays open with everything typed.
			toast.error(errorMessage(error, copy.saveError));
		} finally {
			setBusy(false);
		}
	};

	const canSave = name.trim() !== "" && entries.length > 0 && !busy;

	return (
		<>
			<FormScreen
				primaryAction={{
					label: busy ? copy.saving : routine ? copy.save : copy.create,
					onPress: () => void submit(),
					loading: busy,
					disabled: !canSave,
				}}
			>
				<FormSection>
					<FormTextField
						label={copy.name}
						value={name}
						onChangeText={setName}
						placeholder={copy.namePlaceholder}
						autoCorrect={false}
						returnKeyType="next"
					/>
				</FormSection>

				<FormSection
					title={copy.exercises}
					footer={entries.length === 0 ? copy.needsExercise : undefined}
				>
					{entries.map((entry, index) => (
						<View key={entry.exerciseId} style={styles.entry}>
							<View style={styles.entryHead}>
								<AppText style={styles.entryName}>{entry.name}</AppText>
								<TextAction
									label={copy.remove}
									tone="destructive"
									onPress={() =>
										setEntries((current) =>
											current.filter((_, itemIndex) => itemIndex !== index),
										)
									}
								/>
							</View>
							<View style={styles.numberRow}>
								<StepperField
									label={copy.sets}
									value={entry.defaultSets}
									min={1}
									onChange={(value) => patch(index, { defaultSets: value })}
								/>
								<StepperField
									label={isTimed(entry.exerciseId) ? copy.seconds : copy.reps}
									value={entry.defaultReps}
									min={1}
									step={countStep(isTimed(entry.exerciseId))}
									onChange={(value) => patch(index, { defaultReps: value })}
								/>
								<StepperField
									label="kg"
									value={entry.defaultWeight}
									step={2.5}
									onChange={(value) => patch(index, { defaultWeight: value })}
								/>
							</View>
						</View>
					))}
					<AddRow label={copy.addExercise} onPress={() => setPicking(true)} />
				</FormSection>

				<FormSection footer={copy.loadSuggestionsFooter}>
					<View style={styles.switchRow}>
						<AppText style={styles.switchLabel}>{copy.loadSuggestions}</AppText>
						<Switch
							style={styles.suggestionSwitch}
							accessibilityLabel={copy.loadSuggestions}
							value={suggestions}
							onValueChange={setSuggestions}
							trackColor={{ true: colors.accentFill }}
							testID="routine-load-suggestions"
						/>
					</View>
				</FormSection>
			</FormScreen>

			<ExercisePicker
				visible={picking}
				exercises={exercises}
				onClose={() => setPicking(false)}
				onSelect={(id) => {
					const found = exercises?.find((e) => e._id === id);
					setEntries((prev) =>
						prev.some((e) => e.exerciseId === id)
							? prev
							: [
									...prev,
									{
										exerciseId: id,
										name: found?.name ?? copy.exercise,
										defaultSets: 3,
										defaultReps: isTimed(id) ? TIMED_DEFAULT_SECONDS : 8,
										defaultWeight: 0,
									},
								],
					);
					setPicking(false);
				}}
			/>
		</>
	);
}

const styles = StyleSheet.create({
	entry: {
		gap: spacing.sm,
		padding: spacing.md,
	},
	entryHead: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
	},
	entryName: { fontWeight: "700" },
	numberRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
	switchRow: {
		minHeight: 48,
		flexDirection: "row",
		alignItems: "center",
		gap: spacing.sm,
		paddingHorizontal: spacing.md,
	},
	switchLabel: { flex: 1 },
	// React Native's iOS Switch defaults to alignSelf: "flex-start".
	suggestionSwitch: { alignSelf: "center" },
});
