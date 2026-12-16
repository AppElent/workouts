import { api } from "@convex/_generated/api";
import type { Doc, Id } from "@convex/_generated/dataModel";
import {
	convertLoad,
	countStep,
	getWeightStep,
	isLoadedExercise,
	isTimedExercise,
	type LoadUnit,
	plural,
	remainingPlan,
	SET_LIMITS,
	SET_TYPES,
	type SetType,
	TIMED_DEFAULT_SECONDS,
	validateSetInput,
} from "@foundry/core";
import type { Exercise } from "@foundry/core/exercises";
import { useMutation, useQuery } from "convex/react";
import type { FunctionArgs } from "convex/server";
import { ConvexError } from "convex/values";
import { ChevronUp, Plus, Weight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Stepper } from "#/components/ui/Stepper";
import { useToast } from "#/components/ui/toast";
import { useConvexErrorMessage } from "#/lib/convexError";
import { fmt, useI18n } from "#/lib/i18n";
import { PlateSheet } from "./PlateSheet";
import { plannedTarget } from "./plannedTarget";
import { useRestTimer } from "./RestTimer";
import { SetCard } from "./SetCard";
import { SetRow } from "./SetRow";

interface Props {
	exercise: Exercise;
	sessionId: Id<"workoutSessions">;
	sets: Doc<"sets">[];
	plannedSets: { reps: number; weight: number; unit: LoadUnit }[];
	repeated: Doc<"sets"> | null;
	busy: boolean;
	write: (action: () => Promise<unknown>) => Promise<boolean>;
	onEditSet: (set: Doc<"sets">, exercise: Exercise, weightStep: number) => void;
}

export function ExerciseSection({
	exercise,
	sessionId,
	sets,
	onEditSet,
	plannedSets,
	repeated,
	busy,
	write,
}: Props) {
	const { _id: exerciseId, name: exerciseName, equipment } = exercise;
	const { locale, messages } = useI18n();
	const copy = messages.session.exercise;
	const setTypes = messages.exercise.history.setType;
	const bodyweight = messages.exercise.history.bodyweight;
	const toast = useToast();
	const errorMessage = useConvexErrorMessage();
	const [attempt, setAttempt] = useState<FunctionArgs<
		typeof api.sets.add
	> | null>(null);
	const locked = busy || attempt !== null;
	const addSet = useMutation(api.sets.add);
	const { start: startRest } = useRestTimer();
	const lastExerciseSet = useQuery(api.sets.getLastForExercise, {
		exerciseId,
		excludeSessionId: sessionId,
	});

	const isBodyweight = !isLoadedExercise(exercise);
	/** A hold: the set's count is seconds, stepped in fives. */
	const timed = isTimedExercise(exercise);
	const countLabel = timed ? copy.seconds : copy.reps;
	const defaultCount = timed ? TIMED_DEFAULT_SECONDS : 8;
	const weightStep = getWeightStep(equipment, exercise.weightIncrement);

	const handleEdit = (set: Doc<"sets">) => onEditSet(set, exercise, weightStep);

	const open = remainingPlan(plannedSets, sets);
	const next = open[0];
	const [weight, setWeight] = useState(() => {
		const previous =
			next && (isBodyweight || next.weight > 0) ? next : sets.at(-1);
		return previous ? convertLoad(previous.weight, previous.unit, "kg") : 0;
	});
	const [reps, setReps] = useState(next?.reps ?? defaultCount);
	const [rpe, setRpe] = useState<number | undefined>(undefined);
	const [setType, setSetType] = useState<SetType>("working");
	const [weightInitialized, setWeightInitialized] = useState(
		!!next || sets.length > 0,
	);
	const [freeRepeat, setFreeRepeat] = useState(false);
	const [expanded, setExpanded] = useState(false);
	const [showPlates, setShowPlates] = useState(false);

	const consumedRepeat = useRef<Doc<"sets"> | null>(null);
	const valid = validateSetInput({ weight, reps, rpe }).ok;
	const isBarbell = equipment === "barbell" && !timed;
	useEffect(() => {
		if (!repeated || attempt || consumedRepeat.current === repeated) return;
		consumedRepeat.current = repeated;
		setFreeRepeat(true);
		setWeight(convertLoad(repeated.weight, repeated.unit, "kg"));
		setReps(repeated.reps);
		setRpe(repeated.rpe);
		setSetType(repeated.setType);
		setExpanded(true);
		setWeightInitialized(true);
	}, [repeated, attempt]);

	useEffect(() => {
		if (!weightInitialized && lastExerciseSet !== undefined) {
			const source = next ?? lastExerciseSet;
			setWeight(source ? convertLoad(source.weight, source.unit, "kg") : 0);
			setReps(next?.reps ?? defaultCount);
			setWeightInitialized(true);
		}
	}, [lastExerciseSet, weightInitialized, next, defaultCount]);

	async function handleLogSet() {
		if (!valid || busy) return;
		const payload = attempt ?? {
			operationId: crypto.randomUUID(),
			sessionId,
			exerciseId,
			setNumber: sets.reduce((max, set) => Math.max(max, set.setNumber), 0) + 1,
			reps,
			weight,
			unit: "kg" as const,
			rpe,
			setType,
			...plannedTarget(next, setType, freeRepeat),
		};
		try {
			const saved = await write(() => {
				setAttempt(payload);
				return addSet(payload);
			});
			if (!saved) return;
			setFreeRepeat(false);
			setAttempt(null);
			if (payload.setType !== "warmup") startRest();
		} catch (error) {
			if (error instanceof ConvexError) setAttempt(null);
			toast.error(copy.logFailed, errorMessage(error, copy.logFailedHint));
		}
	}

	return (
		<div className="rounded-xl bg-surface border border-border p-4 sm:p-5">
			<div className="flex items-center justify-between gap-2 mb-4">
				<h3 className="text-base font-semibold text-text">{exerciseName}</h3>
				{isBarbell && (
					<button
						type="button"
						onClick={() => setShowPlates(true)}
						className="flex items-center gap-1.5 shrink-0 px-2.5 h-8 rounded-lg border border-border bg-surface-2 text-xs font-medium text-text-muted hover:text-accent-ink hover:border-accent-ink/40 transition-colors"
					>
						<Weight size={14} />
						{copy.plates}
					</button>
				)}
			</div>

			{!valid && (
				<p role="alert" className="text-sm text-text-muted">
					{fmt(copy.invalid, {
						maxWeight: SET_LIMITS.weight.max,
						minCount: SET_LIMITS.reps.min,
						maxCount: SET_LIMITS.reps.max,
						unit: timed ? copy.invalidUnit.seconds : copy.invalidUnit.reps,
						minRpe: SET_LIMITS.rpe.min,
						maxRpe: SET_LIMITS.rpe.max,
					})}
				</p>
			)}
			{next ? (
				<p className="text-xs text-text-muted mb-3">
					{plural(locale, open.length, copy.planned)} · {next.weight}{" "}
					{next.unit} × {next.reps}
					{timed ? " s" : ""}
				</p>
			) : null}
			{sets.length > 0 && (
				<div className="hidden sm:block mb-4 overflow-x-auto">
					<table className="w-full text-sm">
						<thead>
							<tr className="border-b border-border">
								{[
									"#",
									copy.type,
									copy.weight,
									countLabel,
									"RPE",
									copy.estimate,
									"",
								].map((h) => (
									<th
										key={h}
										className="text-left pb-2 text-xs text-text-muted font-medium pr-3 first:pl-2 whitespace-nowrap"
									>
										{h}
									</th>
								))}
							</tr>
						</thead>
						<tbody>
							{sets.map((set) => (
								<SetRow
									key={set._id}
									set={set}
									timed={timed}
									onEdit={handleEdit}
								/>
							))}
						</tbody>
					</table>
				</div>
			)}

			{sets.length > 0 && (
				<div className="flex sm:hidden flex-col gap-2 mb-4">
					{sets.map((set) => (
						<SetCard
							key={set._id}
							set={set}
							timed={timed}
							onEdit={handleEdit}
						/>
					))}
				</div>
			)}

			{!expanded && (
				<button
					type="button"
					onClick={() => setExpanded(true)}
					aria-expanded={false}
					className="sm:hidden w-full h-12 rounded-full bg-surface-2 border border-border flex items-center gap-2 px-4 text-left active:scale-[0.98] transition-transform"
				>
					<Plus size={18} className="text-accent-ink shrink-0" />
					<span className="text-sm font-semibold text-text shrink-0">
						{copy.addSet}
					</span>
					<span className="text-xs text-text-muted truncate ml-1 tabular-nums">
						{isBodyweight
							? weight > 0
								? `${bodyweight} +${weight} kg`
								: bodyweight
							: `${weight} kg`}{" "}
						· {fmt(timed ? copy.secondsCount : copy.repsCount, { count: reps })}{" "}
						· {setTypes[setType]}
					</span>
				</button>
			)}

			<div
				className={`flex-col gap-2.5 sm:hidden ${expanded ? "flex" : "hidden"}`}
			>
				<div className="flex items-center justify-between">
					<p className="text-xs text-text-muted">
						{fmt(copy.setNumber, { number: sets.length + 1 })}
					</p>
					<button
						type="button"
						onClick={() => setExpanded(false)}
						aria-label={copy.collapse}
						className="p-1 text-text-muted hover:text-text transition-colors"
					>
						<ChevronUp size={16} />
					</button>
				</div>

				<fieldset disabled={locked} className="contents">
					<Stepper
						value={weight}
						onChange={setWeight}
						step={weightStep}
						min={SET_LIMITS.weight.min}
						max={SET_LIMITS.weight.max}
						unit="kg"
						label={isBodyweight ? copy.addedWeight : copy.weight}
					/>

					<Stepper
						value={reps}
						onChange={setReps}
						step={countStep(timed)}
						min={SET_LIMITS.reps.min}
						max={SET_LIMITS.reps.max}
						label={countLabel}
					/>
					<Stepper
						value={rpe ?? 8}
						onChange={setRpe}
						step={SET_LIMITS.rpe.step}
						min={SET_LIMITS.rpe.min}
						max={SET_LIMITS.rpe.max}
						label="RPE"
					/>

					<div className="flex gap-1.5 mt-1">
						{SET_TYPES.map((type) => (
							<button
								key={type}
								type="button"
								onClick={() => setSetType(type)}
								className={[
									"flex-1 h-9 rounded-lg text-xs font-medium transition-all touch-manipulation",
									setType === type
										? "bg-accent-dim text-accent-ink border border-accent-ink/50"
										: "bg-surface-2 text-text-muted border border-border hover:text-text",
								].join(" ")}
							>
								{setTypes[type]}
							</button>
						))}
					</div>

					<button
						type="button"
						onClick={() => setRpe(undefined)}
						className="text-xs text-text-muted"
					>
						{rpe === undefined ? copy.rpeNotRecorded : copy.clearRpe}
					</button>
				</fieldset>
				<button
					type="button"
					onClick={() => void handleLogSet()}
					disabled={!valid || busy}
					className="w-full h-12 rounded-full bg-accent-fill text-on-accent text-body font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:bg-disabled-fill disabled:text-on-disabled disabled:pointer-events-none mt-1"
				>
					<Plus size={18} />
					{copy.logSet}
				</button>
			</div>

			<form
				onSubmit={(e) => {
					e.preventDefault();
					void handleLogSet();
				}}
				className="hidden sm:flex flex-wrap items-end gap-2"
			>
				<fieldset disabled={locked} className="contents">
					<div className="flex flex-col gap-1">
						<label
							htmlFor="set-type"
							className="text-micro text-text-muted uppercase"
						>
							{copy.type}
						</label>
						<select
							id="set-type"
							value={setType}
							onChange={(e) => setSetType(e.target.value as SetType)}
							className="h-8 rounded border border-border bg-surface-2 px-2 text-xs text-text focus:outline-none focus:ring-1 focus:ring-accent-ink"
						>
							{SET_TYPES.map((t) => (
								<option key={t} value={t}>
									{setTypes[t]}
								</option>
							))}
						</select>
					</div>

					<div className="flex flex-col gap-1">
						<label
							htmlFor="set-weight"
							className="text-micro text-text-muted uppercase"
						>
							{isBodyweight ? copy.addedKg : copy.kg}
						</label>
						<input
							id="set-weight"
							type="number"
							min={SET_LIMITS.weight.min}
							max={SET_LIMITS.weight.max}
							step={weightStep}
							value={weight}
							onChange={(e) => setWeight(parseFloat(e.target.value) || 0)}
							className="w-16 h-8 rounded border border-border bg-surface-2 px-2 text-xs text-text text-center focus:outline-none focus:ring-1 focus:ring-accent-ink"
						/>
					</div>

					<div className="flex flex-col gap-1">
						<label
							htmlFor="set-reps"
							className="text-micro text-text-muted uppercase"
						>
							{timed ? copy.sec : copy.reps}
						</label>
						<input
							id="set-reps"
							type="number"
							min={SET_LIMITS.reps.min}
							max={SET_LIMITS.reps.max}
							value={reps}
							onChange={(e) => setReps(parseInt(e.target.value, 10) || 0)}
							className="w-14 h-8 rounded border border-border bg-surface-2 px-2 text-xs text-text text-center focus:outline-none focus:ring-1 focus:ring-accent-ink"
						/>
					</div>
					<div className="flex flex-col gap-1">
						<label
							htmlFor="set-rpe"
							className="text-micro text-text-muted uppercase"
						>
							RPE
						</label>
						<input
							id="set-rpe"
							type="number"
							min={SET_LIMITS.rpe.min}
							max={SET_LIMITS.rpe.max}
							step={SET_LIMITS.rpe.step}
							value={rpe ?? ""}
							onChange={(e) =>
								setRpe(
									e.target.value === "" ? undefined : Number(e.target.value),
								)
							}
							className="w-14 h-8 rounded border border-border bg-surface-2 px-2 text-xs text-text text-center focus:outline-none focus:ring-1 focus:ring-accent-ink"
						/>
					</div>
				</fieldset>
				<button
					type="submit"
					disabled={!valid || busy}
					className="h-8 flex items-center gap-1 px-3 rounded border border-accent-ink/40 text-accent-ink text-xs font-medium hover:bg-accent-dim transition-colors disabled:border-border disabled:bg-disabled-fill disabled:text-on-disabled disabled:pointer-events-none"
				>
					<Plus size={13} />
					{copy.logSet}
				</button>
			</form>

			<PlateSheet
				open={showPlates}
				weight={weight}
				unit="kg"
				exerciseName={exerciseName}
				onClose={() => setShowPlates(false)}
			/>
		</div>
	);
}
