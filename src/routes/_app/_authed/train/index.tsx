import { api } from "@convex/_generated/api";
import type { Doc, Id } from "@convex/_generated/dataModel";
import { plural } from "@foundry/core";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { ChevronRight, Play } from "lucide-react";
import { useId, useState } from "react";
import { NextUpCard } from "#/components/rotation/NextUpCard";
import { RotationRow } from "#/components/rotation/RotationRow";
import { useStartRoutine } from "#/components/routines/useStartRoutine";
import { formatLastDay, sessionName } from "#/components/train/sessionFormat";
import { useConvexErrorMessage } from "#/lib/convexError";
import { fmt, useI18n } from "#/lib/i18n";

export const Route = createFileRoute("/_app/_authed/train/")({
	component: TrainPage,
});

/** The Train hub (APP-1227, choice 1A): start a session, then Routines, WODs and History. */
function TrainPage() {
	const { locale, messages } = useI18n();
	const t = messages.train.hub;
	const navigate = useNavigate();
	const activeSession = useQuery(api.workoutSessions.getActive);
	const routines = useQuery(api.routines.list);
	const wods = useQuery(api.wods.list);
	const summary = useQuery(api.workoutSessions.trainHubSummary);
	const lastFinished = new Map<Id<"routines">, number>(
		summary?.routines.map((r) => [r.routineId, r.lastFinishedAt]),
	);
	const createSession = useMutation(api.workoutSessions.create);
	const errorMessage = useConvexErrorMessage();
	const nameId = useId();

	const [draftName, setDraftName] = useState("");
	const [creating, setCreating] = useState(false);
	const [error, setError] = useState("");

	async function handleStart(e: React.FormEvent) {
		e.preventDefault();
		if (creating || activeSession) return;
		setCreating(true);
		setError("");
		try {
			const sessionId = await createSession({
				name: draftName.trim() || undefined,
			});
			void navigate({ to: "/log/$sessionId", params: { sessionId } });
		} catch (err) {
			setError(errorMessage(err, t.startFailed));
			setCreating(false);
		}
	}

	const time = new Intl.DateTimeFormat(locale, { timeStyle: "short" });

	return (
		<div className="p-4 md:p-6 max-w-2xl mx-auto flex flex-col gap-4">
			<h1 className="text-2xl font-bold text-text">{t.title}</h1>

			{activeSession && (
				<div className="flex items-center gap-3 rounded-xl bg-accent-dim px-4 py-3.5">
					<div className="min-w-0 flex-1">
						<p className="text-sm font-semibold text-accent-ink">
							{t.activeSession}
						</p>
						<p className="mt-0.5 truncate text-xs text-text-muted">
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
						className="inline-flex h-10 shrink-0 items-center rounded-full bg-accent-fill px-4 text-sm font-bold text-on-accent hover:bg-accent-pressed transition-colors"
					>
						{t.resume}
					</Link>
				</div>
			)}

			<form
				onSubmit={(e) => void handleStart(e)}
				className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
			>
				<h2 className="text-base font-semibold text-text">{t.newSession}</h2>
				<label
					htmlFor={nameId}
					className="flex flex-col gap-1.5 text-xs text-text-muted"
				>
					{t.nameLabel}
					<input
						id={nameId}
						type="text"
						placeholder={t.namePlaceholder}
						value={draftName}
						onChange={(e) => setDraftName(e.target.value)}
						className="h-11 rounded-lg border border-border bg-surface-2 px-3 text-base text-text placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-accent-ink"
					/>
				</label>
				<button
					type="submit"
					disabled={creating || !!activeSession}
					className="h-12 rounded-full bg-accent-fill text-on-accent text-[15px] font-bold hover:bg-accent-pressed transition-colors disabled:bg-disabled-fill disabled:text-on-disabled disabled:font-semibold"
				>
					{activeSession ? t.finishFirst : creating ? t.starting : t.startEmpty}
				</button>
				{error && <p className="text-xs text-danger">{error}</p>}
			</form>

			<NextUpCard />

			<section className="rounded-xl border border-border bg-surface px-3 pt-4 pb-1.5">
				<h2 className="mx-1 mb-1.5 text-base font-semibold text-text">
					{t.fromRoutine}
				</h2>
				{routines === undefined ? (
					<div
						aria-busy="true"
						className="mx-1 mb-3 h-12 animate-pulse rounded-lg bg-surface-2"
					/>
				) : routines.length > 0 ? (
					<ul className="divide-y divide-border">
						{routines.map((routine) => (
							<RoutineRow
								key={routine._id}
								routine={routine}
								lastFinishedAt={lastFinished.get(routine._id)}
								disabled={!!activeSession}
							/>
						))}
						<RotationRow />
					</ul>
				) : (
					<p className="mx-1 mb-3 text-sm text-text-muted">
						{t.noRoutines}{" "}
						<Link
							to="/routines"
							className="text-accent-ink hover:underline focus-visible:underline"
						>
							{t.createRoutine}
						</Link>
					</p>
				)}
			</section>

			<nav
				aria-label={t.pages}
				className="overflow-hidden rounded-xl border border-border bg-surface divide-y divide-border"
			>
				<HubRow
					to="/routines"
					label={messages.nav.routines.label}
					count={routines?.length}
				/>
				<HubRow
					to="/wods"
					label={messages.nav.wods.label}
					count={wods?.length}
				/>
				<HubRow
					to="/train/history"
					label={messages.nav.history.label}
					count={
						summary &&
						(summary.capped
							? `${summary.finishedCount}+`
							: summary.finishedCount)
					}
				/>
			</nav>
		</div>
	);
}

function RoutineRow({
	routine,
	lastFinishedAt,
	disabled,
}: {
	routine: Doc<"routines">;
	lastFinishedAt?: number;
	disabled: boolean;
}) {
	const { locale, messages } = useI18n();
	const { start, starting } = useStartRoutine();
	return (
		<li className="flex items-center gap-2.5 px-1 py-2">
			<div className="min-w-0 flex-1">
				<p className="truncate text-[15px] font-semibold text-text">
					{routine.name}
				</p>
				<p className="text-xs text-text-muted">
					{plural(
						locale,
						routine.exercises.length,
						messages.routines.exerciseCount,
					)}
					{lastFinishedAt !== undefined &&
						` · ${fmt(messages.train.hub.lastTrained, {
							date: formatLastDay(locale, lastFinishedAt),
						})}`}
				</p>
			</div>
			<button
				type="button"
				onClick={() => void start(routine._id)}
				disabled={disabled || starting}
				aria-label={fmt(messages.train.hub.startRoutine, {
					name: routine.name,
				})}
				className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent-dim text-accent-ink transition-colors hover:bg-accent-fill hover:text-on-accent disabled:bg-disabled-fill disabled:text-on-disabled"
			>
				<Play size={18} aria-hidden="true" />
			</button>
		</li>
	);
}

function HubRow({
	to,
	label,
	count,
}: {
	to: "/routines" | "/wods" | "/train/history";
	label: string;
	count?: number | string;
}) {
	return (
		<Link
			to={to}
			className="flex h-[52px] items-center gap-3 px-4 text-text transition-colors hover:bg-surface-2 focus-visible:bg-surface-2 outline-none"
		>
			<span className="flex-1 text-[15px] font-medium">{label}</span>
			{count !== undefined && (
				<span className="text-[13px] text-text-muted">{count}</span>
			)}
			<ChevronRight size={16} aria-hidden="true" className="text-text-faint" />
		</Link>
	);
}
