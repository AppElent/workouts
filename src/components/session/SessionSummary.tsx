import { Menu } from "@base-ui/react/menu";
import { api } from "@convex/_generated/api";
import type { Doc } from "@convex/_generated/dataModel";
import {
	exerciseDelta,
	formatDuration,
	formatScore,
	pastRecord,
	plural,
	sessionImage,
	statDeltas,
	timedLookup,
	toKg,
	totalsOf,
} from "@foundry/core";
import type { Exercise } from "@foundry/core/exercises";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import {
	CheckCircle2,
	Dumbbell,
	Ellipsis,
	LayoutDashboard,
	ListChecks,
	XCircle,
} from "lucide-react";
import { useState } from "react";
import { Button } from "#/components/ui/button";
import { useConfirm } from "#/components/ui/confirm-dialog";
import { useToast } from "#/components/ui/toast";
import { useConvexErrorMessage } from "#/lib/convexError";
import { fmt, useI18n } from "#/lib/i18n";
import { formatMediumDate, formatTime } from "#/lib/i18n/format";
import { setCount } from "#/lib/load";
import { SessionShare } from "./SessionShare";

interface Props {
	session: Doc<"workoutSessions">;
	sets: Doc<"sets">[];
	exerciseMap: Map<string, Exercise>;
}

export function SessionSummary({ session, sets, exerciseMap }: Props) {
	const { locale, messages } = useI18n();
	const copy = messages.session.summary;
	const bodyweight = messages.exercise.history.bodyweight;
	const navigate = useNavigate();
	const rename = useMutation(api.workoutSessions.rename);
	const repeat = useMutation(api.workoutSessions.repeat);
	const previous = useQuery(api.workoutSessions.previous, { id: session._id });
	const [name, setName] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const removeSession = useMutation(api.workoutSessions.remove);
	const confirm = useConfirm();
	const toast = useToast();
	const errorMessage = useConvexErrorMessage();
	const wodResults =
		useQuery(api.wodResults.listForSession, { sessionId: session._id }) ?? [];
	const wods = useQuery(api.wods.list) ?? [];
	const wodMap = new Map(wods.map((w) => [w._id as string, w]));

	const isCompleted = session.status === "completed";
	const durationMs = session.endTime
		? session.endTime - session.startTime
		: null;

	const isTimed = timedLookup([...exerciseMap.values()]);
	const image = sessionImage(session, sets, locale, copy.image);
	const today = totalsOf(
		sets,
		durationMs === null ? null : Math.round(durationMs / 1000),
		isTimed,
	);
	const before = previous?.sets
		? totalsOf(previous.sets, previous.durationSeconds, isTimed)
		: null;
	const recap = copy.recap;
	const deltas = statDeltas(
		today,
		before,
		recap,
		locale,
		messages.common.duration,
	);
	const stats = [
		[
			recap.statDuration,
			durationMs === null
				? "—"
				: formatDuration(durationMs / 1000, messages.common.duration),
			deltas.duration?.text,
		],
		[
			recap.statVolume,
			`${Math.round(today.volume).toLocaleString(locale)} kg`,
			deltas.volume?.text,
		],
		[recap.statSets, String(today.workingSets), deltas.sets?.text],
		[recap.statReps, String(today.reps), deltas.reps?.text],
	] as const;

	const exerciseIds: string[] = [];
	for (const s of sets) {
		if (!exerciseIds.includes(s.exerciseId as string)) {
			exerciseIds.push(s.exerciseId as string);
		}
	}

	const exerciseBreakdown = exerciseIds.map((id) => {
		const exerciseSets = sets.filter((s) => (s.exerciseId as string) === id);
		const bestSet = exerciseSets.reduce(
			(best, s) =>
				toKg(s.weight, s.unit) > toKg(best.weight, best.unit) ? s : best,
			exerciseSets[0],
		);
		return {
			id,
			name: exerciseMap.get(id)?.name ?? copy.unknownExercise,
			sets: exerciseSets,
			bestSet,
			record: pastRecord(
				exerciseSets,
				exerciseMap.get(id),
				session.exercises?.find((e) => e.exerciseId === id)?.references,
			),
			change: before?.top[id]
				? exerciseDelta(id, isTimed(id), today, before, recap, locale)
				: null,
		};
	});

	async function submit() {
		if (busy) return;
		setBusy(true);
		try {
			if (name !== null) {
				await rename({ id: session._id, name });
				setName(null);
				return;
			}
			const result = await repeat({ id: session._id });
			if (
				!result.existing ||
				(await confirm({ title: copy.active, confirmLabel: copy.resume }))
			)
				void navigate({
					to: "/log/$sessionId",
					params: { sessionId: result.sessionId },
				});
		} catch (error) {
			toast.error(copy.failed, errorMessage(error, messages.session.tryAgain));
		} finally {
			setBusy(false);
		}
	}
	async function handleDelete() {
		const ok = await confirm({
			title: copy.deleteConfirm.title,
			description: copy.deleteConfirm.description,
			confirmLabel: copy.deleteConfirm.confirm,
			destructive: true,
		});
		if (!ok) return;
		try {
			await removeSession({ id: session._id });
		} catch (err) {
			toast.error(
				copy.deleteFailed,
				errorMessage(err, messages.session.tryAgain),
			);
			return;
		}
		void navigate({ to: "/train" });
	}

	return (
		<div className="p-4 sm:p-6 max-w-3xl mx-auto">
			<div className="mb-6">
				<div className="flex items-center gap-2 mb-2">
					{isCompleted ? (
						<>
							<CheckCircle2 size={16} className="text-accent-ink" />
							<span className="text-xs font-medium px-2 py-0.5 rounded-full bg-accent-dim text-accent-ink">
								{copy.completed}
							</span>
						</>
					) : (
						<>
							<XCircle size={16} className="text-text-muted" />
							<span className="text-xs font-medium px-2 py-0.5 rounded-full bg-text/5 text-text-muted">
								{copy.cancelled}
							</span>
						</>
					)}

					<Menu.Root>
						<Menu.Trigger
							aria-label={copy.more}
							disabled={busy || name !== null}
							className="ml-auto p-2 rounded-lg hover:bg-surface-2"
						>
							<Ellipsis size={20} />
						</Menu.Trigger>
						<Menu.Portal>
							<Menu.Positioner align="end" className="z-50">
								<Menu.Popup className="rounded-xl border border-border bg-surface-2 p-1 shadow-lg">
									<Menu.Item
										className="px-4 py-3 rounded-lg data-highlighted:bg-text/10"
										onClick={() => setName(session.name ?? "")}
									>
										{copy.edit}
									</Menu.Item>
									<Menu.Item
										className="px-4 py-3 rounded-lg text-danger data-highlighted:bg-text/10"
										onClick={() => void handleDelete()}
									>
										{copy.delete}
									</Menu.Item>
								</Menu.Popup>
							</Menu.Positioner>
						</Menu.Portal>
					</Menu.Root>
				</div>
				{name === null ? (
					<h1 className="text-xl font-bold text-text">
						{session.name ?? copy.untitled}
					</h1>
				) : (
					<form
						className="flex flex-wrap gap-2"
						onSubmit={(e) => {
							e.preventDefault();
							void submit();
						}}
					>
						<input
							aria-label={copy.name}
							className="min-w-0 flex-1 border border-border rounded-lg px-2"
							maxLength={200}
							required
							value={name}
							disabled={busy}
							onChange={(e) => setName(e.target.value)}
						/>
						<Button type="submit" disabled={!name.trim()} loading={busy}>
							{copy.save}
						</Button>
						<Button
							type="button"
							variant="ghost"
							disabled={busy}
							onClick={() => setName(null)}
						>
							{copy.cancel}
						</Button>
					</form>
				)}
				<div className="flex items-center gap-3 mt-1 text-xs text-text-muted">
					<span>
						{fmt(copy.when, {
							time: formatTime(locale, session.startTime),
							date: formatMediumDate(locale, session.startTime),
						})}
					</span>
				</div>
			</div>
			<div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
				{stats.map(([label, value, delta]) => (
					<div key={label} className="rounded-xl bg-text/5 p-4">
						<p className="text-xs text-text-muted mb-1">{label}</p>
						<p className="text-xl font-bold tabular-nums">{value}</p>
						{delta && <p className="text-sm">{delta}</p>}
					</div>
				))}
			</div>
			{exerciseBreakdown.some((ex) => ex.record) && (
				<section className="mb-6">
					<h2 className="text-sm font-semibold mb-2">{recap.records}</h2>
					{exerciseBreakdown.map(({ id, name, record }) => {
						if (!record?.best || !record.topLoad) return null;
						const { unit, kg, typedLbs, reps } = record.topLoad;
						const set =
							(typedLbs ?? kg).toLocaleString(locale) +
							" " +
							unit +
							" × " +
							reps;
						return (
							<div
								key={id}
								className="rounded-xl flex justify-between gap-2 bg-accent-dim p-4 mb-2"
							>
								<div>
									<strong>{name}</strong>
									<p className="text-sm">
										{fmt(
											record.best.measured
												? recap.recordMeasured
												: recap.recordEstimated,
											{ set },
										)}
									</p>
								</div>
								<div className="shrink-0 text-right">
									<strong className="text-accent-ink tabular-nums">
										{record.best.measured ? "" : "≈ "}
										{record.best.value.toLocaleString(locale, {
											maximumFractionDigits: record.best.measured ? 1 : 0,
										})}{" "}
										kg
									</strong>
									{record.was !== null && (
										<p className="text-xs text-text-muted">
											{fmt(recap.heroWas, {
												value: Math.round(record.was).toLocaleString(locale),
											})}
										</p>
									)}
								</div>
							</div>
						);
					})}
				</section>
			)}
			{previous?.sets && (
				<h2 className="text-sm font-semibold mb-2">
					{fmt(recap.exercisesVs, {
						date: formatMediumDate(locale, previous.date),
					})}
				</h2>
			)}
			<div className="flex flex-col gap-3 mb-8">
				{exerciseBreakdown.length === 0 ? (
					<div className="rounded-xl bg-text/5 p-4 text-sm text-text-muted flex items-center gap-2">
						<Dumbbell size={14} />
						{copy.noSets}
					</div>
				) : (
					exerciseBreakdown.map((ex) => (
						<div key={ex.id} className="rounded-xl bg-text/5 p-4">
							<div className="flex items-center justify-between mb-2">
								<span className="text-sm font-semibold text-text">
									{ex.name}{" "}
									{ex.change && (
										<span className="ml-2 font-normal">{ex.change.text}</span>
									)}
								</span>
								<span className="text-xs text-text-muted">
									{plural(locale, ex.sets.length, copy.sets)}
								</span>
							</div>
							<div className="flex flex-wrap gap-2">
								{ex.sets.map((s, i) => (
									<span
										key={s._id}
										className={`text-xs px-2 py-1 rounded-md ${
											s.setType === "warmup"
												? "bg-warn-soft text-warn"
												: "bg-text/5 text-text-muted"
										}`}
									>
										{i + 1}.{" "}
										{s.weight > 0
											? `${s.weight.toLocaleString(locale)}${s.unit}`
											: bodyweight}{" "}
										× {setCount(s, isTimed(ex.id))}
									</span>
								))}
							</div>
							{ex.bestSet && ex.bestSet.weight > 0 && !isTimed(ex.id) && (
								<p className="text-xs text-text-muted mt-2">
									{fmt(copy.best, {
										load: `${ex.bestSet.weight.toLocaleString(locale)}${ex.bestSet.unit}`,
										reps: ex.bestSet.reps,
									})}
								</p>
							)}
						</div>
					))
				)}
			</div>

			{wodResults.length > 0 && (
				<div className="mt-4 mb-8 flex flex-col gap-2">
					<h3 className="text-sm font-semibold text-text">{copy.wods}</h3>
					{wodResults.map((r) => {
						const wod = wodMap.get(r.wodId as string);
						if (!wod) return null;
						return (
							<div
								key={r._id}
								className="flex items-center justify-between rounded-lg bg-surface-2 border border-border px-4 py-2.5"
							>
								<span className="text-sm text-text">{wod.name}</span>
								<span className="text-sm text-accent-ink tabular-nums">
									{formatScore(wod.type, r)}{" "}
									<span className="text-micro uppercase text-text-muted">
										{messages.wods.rxScaled[r.rxScaled]}
									</span>
								</span>
							</div>
						);
					})}
				</div>
			)}

			<div className="flex flex-col sm:flex-row gap-3 flex-wrap">
				{sets.some(
					(set) => set.setType !== "warmup" && !set.performanceVerified,
				) && (
					<p className="text-sm text-text-muted sm:basis-full">
						{copy.unverified}
					</p>
				)}
				{name === null && (
					<Button
						className="h-11 sm:flex-1"
						loading={busy}
						onClick={() => void submit()}
					>
						{copy.repeat}
					</Button>
				)}
				{name === null && image ? (
					<SessionShare
						key={JSON.stringify([session._id, image])}
						image={image}
					/>
				) : null}
				<Link
					to="/dashboard"
					className="sm:flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-text-muted text-sm hover:bg-surface-2 transition-colors"
				>
					<LayoutDashboard size={15} />
					{copy.dashboard}
				</Link>
				<Link
					to="/train"
					className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-border text-text-muted text-sm hover:text-text hover:border-border-strong transition-colors"
				>
					<ListChecks size={15} />
					{copy.backToLog}
				</Link>
			</div>
		</div>
	);
}
