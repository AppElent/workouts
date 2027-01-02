import { api } from "@convex/_generated/api";
import type { LoadUnit, StrengthReferenceSource } from "@foundry/core";
import type { ExerciseId } from "@foundry/core/exercises";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { Clock, Dumbbell, Smartphone } from "lucide-react";
import { WeeklyCheckIn } from "#/components/nutrition/WeeklyCheckIn";
import { NextUpCard } from "#/components/rotation/NextUpCard";
import { SessionRow } from "#/components/train/SessionRow";
import { sessionName } from "#/components/train/sessionFormat";
import { useExercises } from "#/lib/exercises";
import { fmt, useI18n, useMessages } from "#/lib/i18n";

export const Route = createFileRoute("/_app/_authed/dashboard/")({
	component: DashboardPage,
});

function DashboardPage() {
	const { locale, messages } = useI18n();
	const t = messages.train.home;
	const recentSessions = useQuery(api.workoutSessions.listRecentFinished, {
		limit: 5,
	});
	const activeSession = useQuery(api.workoutSessions.getActive);
	const exercises = useExercises();
	const currentOrms = useQuery(api.oneRepMaxes.listCurrentForUser) ?? [];

	const exerciseNameById = new Map(
		exercises.map((ex) => [ex._id as string, ex.name]),
	);
	const topOrms = [...currentOrms]
		.sort((a, b) => b.value - a.value)
		.slice(0, 10)
		.filter((orm) => exerciseNameById.has(orm.exerciseId as string));
	const time = new Intl.DateTimeFormat(locale, { timeStyle: "short" });

	return (
		<div className="p-4 md:p-6 max-w-4xl mx-auto">
			<h1 className="text-2xl font-bold text-text mb-6">{t.title}</h1>

			{activeSession && (
				<div className="mb-6 rounded-xl bg-accent-dim p-4 flex items-center justify-between gap-4">
					<div className="min-w-0">
						<div className="flex items-center gap-1.5 mb-0.5">
							<Clock size={14} aria-hidden="true" className="text-accent-ink" />
							<p className="text-sm font-semibold text-accent-ink">
								{t.activeSession}
							</p>
						</div>
						<p className="text-xs text-text-muted mt-0.5 truncate">
							{sessionName(locale, messages.train.summary, {
								name: activeSession.name,
								date: activeSession.startTime,
							})}{" "}
							·{" "}
							{fmt(t.startedAt, {
								time: time.format(new Date(activeSession.startTime)),
							})}
						</p>
					</div>
					<Link
						to="/log/$sessionId"
						params={{ sessionId: activeSession._id }}
						className="shrink-0 px-4 py-2 rounded-full bg-accent-fill text-on-accent text-sm font-bold hover:bg-accent-pressed transition-colors"
					>
						{t.resume}
					</Link>
				</div>
			)}

			{!activeSession && (
				<div className="mb-8">
					<Link
						to="/train"
						className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-accent-fill text-on-accent font-bold text-sm hover:bg-accent-pressed transition-colors"
					>
						<Dumbbell size={16} aria-hidden="true" />
						{t.startSession}
					</Link>
				</div>
			)}

			<div className="mb-6 empty:hidden">
				<NextUpCard />
			</div>
			<WeeklyCheckIn />

			<div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
				<section className="rounded-xl bg-surface border border-border p-5">
					<h2 className="text-sm font-semibold text-text mb-2">{t.recent}</h2>
					{recentSessions === undefined ? (
						<div aria-busy="true" className="flex flex-col gap-3 py-2">
							{[0, 1, 2].map((row) => (
								<div
									key={row}
									className="h-10 animate-pulse rounded-lg bg-surface-2"
								/>
							))}
						</div>
					) : recentSessions.length > 0 ? (
						<>
							<div className="flex flex-col divide-y divide-border">
								{recentSessions.map((session) => (
									<SessionRow key={session._id} session={session} />
								))}
							</div>
							<Link
								to="/train/history"
								className="mt-3 inline-block text-sm font-medium text-accent-ink hover:underline focus-visible:underline"
							>
								{t.allSessions}
							</Link>
						</>
					) : (
						<p className="text-sm text-text-muted">
							{t.noSessions}{" "}
							<Link
								to="/train"
								className="text-accent-ink hover:underline focus-visible:underline"
							>
								{t.logFirst}
							</Link>
						</p>
					)}
				</section>

				<section className="rounded-xl bg-surface border border-border p-5">
					<h2 className="text-sm font-semibold text-text mb-4">
						{t.topOneRepMaxes}
					</h2>
					{topOrms.length > 0 ? (
						<div className="flex flex-col divide-y divide-border">
							{topOrms.map((orm) => (
								<ExerciseOrmRow
									key={orm._id}
									exerciseId={orm.exerciseId as ExerciseId}
									exerciseName={
										exerciseNameById.get(orm.exerciseId as string) ?? ""
									}
									value={orm.value}
									unit={orm.unit}
									source={orm.source}
								/>
							))}
						</div>
					) : (
						<p className="text-sm text-text-muted">{t.noOneRepMaxes}</p>
					)}
				</section>
			</div>

			<aside className="mt-6 flex items-center gap-3 rounded-xl bg-surface-2 p-4 text-sm text-text-muted">
				<Smartphone size={18} aria-hidden="true" className="shrink-0" />
				<p>{t.scopeNote}</p>
			</aside>
		</div>
	);
}

function ExerciseOrmRow({
	exerciseId,
	exerciseName,
	value,
	unit,
	source,
}: {
	exerciseId: ExerciseId;
	exerciseName: string;
	value: number;
	unit: LoadUnit;
	source: StrengthReferenceSource;
}) {
	const t = useMessages().train.home;
	return (
		<div className="py-2.5 flex items-center justify-between">
			<Link
				to="/exercises/$id"
				params={{ id: exerciseId }}
				className="text-sm text-text hover:underline focus-visible:underline"
			>
				{exerciseName}
			</Link>
			<div className="flex items-center gap-1.5">
				<span className="text-base font-bold text-text">{value}</span>
				<span className="text-xs text-text-muted">{unit}</span>
				<span className="text-micro ml-1 text-text-faint">
					{source === "calculated"
						? t.estimated
						: source === "manual"
							? t.manual
							: t.recorded}
				</span>
			</div>
		</div>
	);
}
