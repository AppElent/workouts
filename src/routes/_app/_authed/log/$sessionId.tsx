import { api } from "@convex/_generated/api";
import type { Doc, Id } from "@convex/_generated/dataModel";
import { isTimedExercise, parseConvexError } from "@foundry/core";
import type { ExerciseId } from "@foundry/core/exercises";
import { HOSTED_WORKOUTS_ENABLED } from "@foundry/core/features";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { CheckCircle, Plus, XCircle } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ExercisePicker } from "#/components/exercises/ExercisePicker";
import { HostedScoreForm } from "#/components/hosted/HostedScoreForm";
import { ExerciseSection } from "#/components/session/ExerciseSection";
import { HostedSessionPlan } from "#/components/session/HostedSessionPlan";
import { RestTimerProvider } from "#/components/session/RestTimer";
import { SessionSummary } from "#/components/session/SessionSummary";
import { SessionWods } from "#/components/session/SessionWods";
import { SetEditSheet } from "#/components/session/SetEditSheet";
import { useConfirm } from "#/components/ui/confirm-dialog";
import { Modal, ModalHeader } from "#/components/ui/Modal";
import { useToast } from "#/components/ui/toast";
import { useConvexErrorMessage } from "#/lib/convexError";
import { useExercises } from "#/lib/exercises";
import { fmt, useI18n } from "#/lib/i18n";
import { formatShortDate, formatTime } from "#/lib/i18n/format";

function isEmptySessionError(error: unknown) {
	return parseConvexError(error).code === "emptySession";
}

export const Route = createFileRoute("/_app/_authed/log/$sessionId")({
	component: ActiveSessionPage,
});

function ActiveSessionPage() {
	const { sessionId } = Route.useParams();

	const session = useQuery(api.workoutSessions.getById, {
		id: sessionId as Id<"workoutSessions">,
	});
	const sets =
		useQuery(api.sets.listForSession, {
			sessionId: sessionId as Id<"workoutSessions">,
		}) ?? [];
	// While Hosted Workouts are parked (APP-437), a session that came from one
	// renders as a normal session: no hosted plan, and the normal WOD list.
	const hostedParticipant = useQuery(
		api.hostedWorkoutParticipants.getBySession,
		HOSTED_WORKOUTS_ENABLED
			? { sessionId: sessionId as Id<"workoutSessions"> }
			: "skip",
	);

	const finishSession = useMutation(api.workoutSessions.finish);
	const cancelSession = useMutation(api.workoutSessions.cancel);
	const addExercise = useMutation(api.workoutSessions.addExercise);
	const confirm = useConfirm();
	const toast = useToast();
	const errorMessage = useConvexErrorMessage();
	const { locale, messages } = useI18n();
	const hostedCopy = messages.hosted;
	const copy = messages.session;
	const submitHostedScore = useMutation(
		api.hostedWorkoutSubmissions.submitForSession,
	);

	const [showAddExercise, setShowAddExercise] = useState(false);
	const [repeated, setRepeated] = useState<Doc<"sets"> | null>(null);
	const [busy, setBusy] = useState(false);
	const writePending = useRef(false);
	async function write(action: () => Promise<unknown>) {
		if (writePending.current) return false;
		writePending.current = true;
		setBusy(true);
		try {
			await action();
			return true;
		} finally {
			writePending.current = false;
			setBusy(false);
		}
	}
	const [editing, setEditing] = useState<{
		setId: Id<"sets">;
		exerciseName: string;
		timed: boolean;
		weightStep: number;
	} | null>(null);

	const editingSet = useMemo(() => {
		if (!editing) return null;
		return sets.find((s) => s._id === editing.setId) ?? null;
	}, [editing, sets]);

	useEffect(() => {
		if (editing && !editingSet) setEditing(null);
	}, [editing, editingSet]);

	const bottomRef = useRef<HTMLDivElement>(null);
	const prevCountRef = useRef<number | null>(null);

	const exerciseIds: ExerciseId[] =
		session?.exercises?.map((exercise) => exercise.exerciseId) ?? [];
	for (const set of sets) {
		if (!exerciseIds.includes(set.exerciseId)) {
			exerciseIds.push(set.exerciseId);
		}
	}
	if (hostedParticipant) {
		for (const block of hostedParticipant.hosted.template.strengthBlocks) {
			if (block.exerciseId && !exerciseIds.includes(block.exerciseId)) {
				exerciseIds.push(block.exerciseId);
			}
		}
	}

	useEffect(() => {
		if (
			prevCountRef.current !== null &&
			exerciseIds.length > prevCountRef.current
		) {
			bottomRef.current?.scrollIntoView({ behavior: "smooth" });
		}
		prevCountRef.current = exerciseIds.length;
	}, [exerciseIds.length]);

	const exercises = useExercises();
	const exerciseMap = new Map(exercises.map((ex) => [ex._id as string, ex]));

	async function handleExerciseSelect(exerciseId: ExerciseId) {
		try {
			if (
				await write(() =>
					addExercise({
						sessionId: sessionId as Id<"workoutSessions">,
						exerciseId,
					}),
				)
			)
				setShowAddExercise(false);
		} catch (error) {
			toast.error(copy.addExerciseFailed, errorMessage(error, copy.tryAgain));
		}
	}

	async function handleFinish() {
		if (writePending.current) return;
		const unfinished = session?.exercises?.some(
			(exercise) =>
				sets.filter((set) => set.exerciseId === exercise.exerciseId).length <
				exercise.plannedSets.length,
		);
		if (
			!(await confirm({
				title:
					sets.length === 0
						? copy.finishConfirm.titleEmpty
						: copy.finishConfirm.title,
				description: unfinished
					? copy.finishConfirm.descriptionUnfinished
					: copy.finishConfirm.description,
				confirmLabel: copy.finishConfirm.confirm,
				cancelLabel: copy.finishConfirm.keepGoing,
			}))
		)
			return;
		try {
			await write(() =>
				finishSession({ id: sessionId as Id<"workoutSessions"> }),
			);
		} catch (err) {
			if (isEmptySessionError(err)) {
				await handleCancel();
				return;
			}
			toast.error(copy.finishFailed, errorMessage(err, copy.tryAgain));
		}
	}

	async function handleCancel() {
		if (writePending.current) return;
		const ok = await confirm({
			title: copy.cancelConfirm.title,
			description: copy.cancelConfirm.description,
			confirmLabel: copy.cancelConfirm.confirm,
			cancelLabel: copy.finishConfirm.keepGoing,
			destructive: true,
		});
		if (!ok) return;
		try {
			await write(() =>
				cancelSession({ id: sessionId as Id<"workoutSessions"> }),
			);
		} catch (err) {
			toast.error(copy.cancelFailed, errorMessage(err, copy.tryAgain));
		}
	}

	if (session === undefined) {
		return <div className="p-6 text-text-muted text-sm">{copy.loading}</div>;
	}
	if (session === null) {
		return <div className="p-6 text-danger text-sm">{copy.notFound}</div>;
	}

	if (session.status !== "active") {
		return (
			<SessionSummary session={session} sets={sets} exerciseMap={exerciseMap} />
		);
	}

	return (
		<RestTimerProvider>
			<div className="p-4 sm:p-6 max-w-3xl mx-auto">
				<div className="mb-6">
					<h1 className="text-xl font-bold text-text">
						{session.name ??
							fmt(copy.untitled, {
								date: formatShortDate(locale, session.startTime),
							})}
					</h1>
					<p className="text-xs text-text-muted mt-1">
						{fmt(copy.started, {
							time: formatTime(locale, session.startTime),
							date: formatShortDate(locale, session.startTime),
						})}
					</p>
					<div className="flex items-center gap-2 mt-4">
						<button
							type="button"
							onClick={() => void handleFinish()}
							disabled={busy}
							className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-accent-fill text-on-accent text-sm font-bold hover:bg-accent-pressed transition-colors disabled:bg-disabled-fill disabled:text-on-disabled"
						>
							<CheckCircle size={15} />
							{copy.finish}
						</button>
						<button
							type="button"
							onClick={() => void handleCancel()}
							disabled={busy}
							className="flex items-center gap-1.5 px-3 py-2.5 rounded-lg border border-border text-text-muted text-sm hover:text-danger hover:border-danger/30 transition-colors disabled:text-on-disabled"
						>
							<XCircle size={15} />
							{copy.cancel}
						</button>
					</div>
				</div>

				<div className="flex flex-col gap-4 mb-6">
					{exerciseIds.map((exerciseId) => {
						const exercise = exerciseMap.get(exerciseId as string);
						if (!exercise) return null;
						const exerciseSets = sets.filter(
							(s) => s.exerciseId === exerciseId,
						);
						return (
							<ExerciseSection
								key={exerciseId}
								exercise={exercise}
								sessionId={sessionId as Id<"workoutSessions">}
								sets={exerciseSets}
								plannedSets={
									session.exercises?.find(
										(exercise) => exercise.exerciseId === exerciseId,
									)?.plannedSets ?? []
								}
								repeated={repeated?.exerciseId === exerciseId ? repeated : null}
								busy={busy}
								write={write}
								onEditSet={(s, edited, step) =>
									setEditing({
										setId: s._id,
										exerciseName: edited.name,
										timed: isTimedExercise(edited),
										weightStep: step,
									})
								}
							/>
						);
					})}
					{hostedParticipant && (
						<HostedSessionPlan
							strengthBlocks={hostedParticipant.hosted.template.strengthBlocks}
						/>
					)}
				</div>

				<div ref={bottomRef} />

				<button
					type="button"
					onClick={() => setShowAddExercise(true)}
					className="w-full flex items-center justify-center gap-2 py-3 rounded-xl border border-border text-text-muted text-sm hover:border-accent-ink/40 hover:text-accent-ink transition-colors"
				>
					<Plus size={16} />
					{copy.addExercise}
				</button>

				<Modal open={showAddExercise} onOpenChange={setShowAddExercise}>
					<ModalHeader title={copy.addExercise} />
					<ExercisePicker
						autoFocus
						onSelect={(exercise) => void handleExerciseSelect(exercise._id)}
					/>
				</Modal>

				{hostedParticipant ? (
					<div className="mt-4">
						<HostedScoreForm
							wodBlocks={hostedParticipant.hosted.template.wodBlocks}
							submitLabel={hostedCopy.scoreForm.submitHosted}
							onSubmit={async (payload) => {
								if (
									!(await write(() =>
										submitHostedScore({
											sessionId: sessionId as Id<"workoutSessions">,
											...payload,
										}),
									))
								)
									throw new Error(copy.hostedBusy);
							}}
						/>
					</div>
				) : (
					<SessionWods sessionId={sessionId as Id<"workoutSessions">} />
				)}

				<SetEditSheet
					set={editingSet}
					exerciseName={editing?.exerciseName ?? ""}
					timed={editing?.timed ?? false}
					weightStep={editing?.weightStep ?? 2.5}
					onClose={() => setEditing(null)}
					onRepeat={(set) => setRepeated({ ...set })}
					busy={busy}
					write={write}
				/>
			</div>
		</RestTimerProvider>
	);
}
