import { api } from "@convex/_generated/api";
import {
	deviceUtcOffsetMinutes,
	fmt,
	isoDateAt,
	plural,
	toKg,
	weightTrendSpan,
} from "@foundry/core";
import { Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ChartColumn, ChevronRight, Dumbbell, Scale } from "lucide-react";
import { useMemo } from "react";
import { EmptyState } from "#/components/ui/empty-state";
import { useExercises } from "#/lib/exercises";
import { useI18n } from "#/lib/i18n";
import { formatShortDate } from "#/lib/i18n/format";
import { cn } from "#/lib/utils";

type Overview = FunctionReturnType<typeof api.progress.overview>;

const CARD = "rounded-2xl border border-border bg-surface p-4";
const OVERLINE = "text-xs font-semibold uppercase tracking-wide text-text";

/** One decimal at most, in the reader's locale: 122.5 → "122,5". */
function useNumber() {
	const { locale } = useI18n();
	return useMemo(() => {
		const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
		return (value: number) => format.format(Math.round(value * 10) / 10);
	}, [locale]);
}

/** Exercise names by ID, shipped and personal. */
function useExerciseNames() {
	const exercises = useExercises();
	return useMemo(
		() => new Map(exercises.map((e) => [e._id as string, e.name])),
		[exercises],
	);
}

/**
 * What Progress opens on, on the web (APP-1222, designs/app/progress-overview_final.md):
 * the phone's strength cards and the weight trend; Running and Cycling stay on
 * the phone. An account with nothing logged sees one empty state.
 */
export function ProgressOverview() {
	const { messages } = useI18n();
	const copy = messages.progress.overview;
	const offset = deviceUtcOffsetMinutes();
	const overview = useQuery(api.progress.overview, {
		today: isoDateAt(Date.now(), offset),
		timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
		utcOffsetMinutes: offset,
	});

	if (overview === undefined) {
		return (
			<div
				role="status"
				aria-label={messages.progress.loading}
				className="grid gap-4 md:grid-cols-2"
			>
				{[0, 1, 2, 3].map((i) => (
					<div key={i} className={cn(CARD, "h-40 animate-pulse")} />
				))}
			</div>
		);
	}

	if (
		!overview.hasStrength &&
		!overview.hasEndurance &&
		overview.bodyWeight.latest === null
	) {
		return (
			<EmptyState
				icon={ChartColumn}
				title={copy.emptyTitle}
				description={copy.emptyBody}
				action={
					<Link
						to="/train"
						className="inline-flex h-9 items-center rounded-lg bg-accent-fill px-3 text-sm font-bold text-on-accent hover:bg-accent-pressed"
					>
						{copy.start}
					</Link>
				}
			/>
		);
	}

	return (
		<div className="flex flex-col gap-4">
			<div className="grid gap-4 md:grid-cols-2">
				{overview.hasStrength ? (
					<>
						<MuscleGroupCard groups={overview.muscleGroups} />
						{overview.topLifts.length > 0 && (
							<LiftsCard lifts={overview.topLifts} />
						)}
						{overview.records.length > 0 && (
							<RecordsCard records={overview.records} />
						)}
					</>
				) : (
					<EmptyState
						icon={Dumbbell}
						title={copy.noStrengthTitle}
						description={copy.noStrengthBody}
						className="md:col-span-2"
					/>
				)}
				<WeightCard weight={overview.bodyWeight} />
			</div>
			<div className="flex flex-wrap gap-3">
				<LinkTile view="exercises" icon={Dumbbell} label={copy.allExercises} />
				<LinkTile view="body" icon={Scale} label={copy.body} />
			</div>
		</div>
	);
}

/** A tile under the cards that opens a sub-view of Progress. */
function LinkTile({
	view,
	icon: Icon,
	label,
}: {
	view: "exercises" | "body";
	icon: typeof Scale;
	label: string;
}) {
	return (
		<Link
			to="/progress"
			search={{ view }}
			className="flex items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3 text-sm font-semibold text-text hover:bg-surface-2"
		>
			<Icon size={18} aria-hidden="true" className="text-text-muted" />
			{label}
			<ChevronRight size={16} aria-hidden="true" className="text-text-faint" />
		</Link>
	);
}

function MuscleGroupCard({ groups }: { groups: Overview["muscleGroups"] }) {
	const { messages } = useI18n();
	const copy = messages.progress.overview;
	const number = useNumber();
	const max = Math.max(1, ...groups.flatMap((g) => [g.sets, g.average]));
	return (
		<section className={CARD} aria-labelledby="progress-muscles">
			<h2 id="progress-muscles" className={OVERLINE}>
				{copy.muscleTitle}
			</h2>
			{groups.every((g) => g.sets === 0) && (
				<p className="mt-3 text-sm text-text-muted">{copy.noSetsThisWeek}</p>
			)}
			<ul className="mt-3 flex flex-col gap-2.5">
				{groups.map((g) => (
					<li
						key={g.group}
						aria-label={fmt(copy.muscleRow, {
							group: copy.groups[g.group],
							sets: g.sets,
							average: number(g.average),
						})}
						className="grid grid-cols-[6rem_1fr_auto] items-center gap-3 text-sm"
					>
						<span className="text-text" aria-hidden="true">
							{copy.groups[g.group]}
						</span>
						<span className="relative h-2 rounded-full bg-surface-2">
							<span
								className="absolute inset-y-0 left-0 rounded-full bg-text-muted"
								style={{ width: `${(g.sets / max) * 100}%` }}
							/>
							<span
								className="absolute -inset-y-1 border-l-2 border-dotted border-text"
								style={{ left: `${(g.average / max) * 100}%` }}
							/>
						</span>
						<span className="tabular-nums text-text" aria-hidden="true">
							{g.sets}{" "}
							<span className="text-text-muted">
								{fmt(copy.average, { n: number(g.average) })}
							</span>
						</span>
					</li>
				))}
			</ul>
			<p className="mt-3 text-xs text-text-muted">{copy.averageNote}</p>
		</section>
	);
}

function LiftsCard({ lifts }: { lifts: Overview["topLifts"] }) {
	const { messages } = useI18n();
	const copy = messages.progress.overview;
	const names = useExerciseNames();
	const number = useNumber();
	return (
		<section className={CARD} aria-labelledby="progress-lifts">
			<h2 id="progress-lifts" className={OVERLINE}>
				{copy.liftsTitle}
			</h2>
			<ul className="mt-2 divide-y divide-separator">
				{lifts.map((lift) => {
					const first = lift.points[0]?.valueKg ?? 0;
					const last = lift.points[lift.points.length - 1]?.valueKg ?? 0;
					const change = Math.round((last - first) * 10) / 10;
					return (
						<li key={lift.exerciseId}>
							<Link
								to="/progress"
								search={{ exercise: lift.exerciseId }}
								className="grid grid-cols-[1fr_auto_auto] items-center gap-3 py-2.5 text-sm hover:text-accent-ink"
							>
								<span className="truncate text-text">
									{names.get(lift.exerciseId) ?? ""}
								</span>
								<Sparkline values={lift.points.map((p) => p.valueKg)} />
								<span className="text-right tabular-nums">
									<span className="font-semibold text-text">
										{number(last)} kg
									</span>
									<span className="block text-xs text-text-muted">
										{change > 0
											? fmt(copy.up, { n: number(change) })
											: change < 0
												? fmt(copy.down, { n: number(-change) })
												: copy.same}
									</span>
								</span>
							</Link>
						</li>
					);
				})}
			</ul>
		</section>
	);
}

function RecordsCard({ records }: { records: Overview["records"] }) {
	const { locale, messages } = useI18n();
	const copy = messages.progress.overview;
	const names = useExerciseNames();
	const number = useNumber();
	return (
		<section className={CARD} aria-labelledby="progress-records">
			<h2 id="progress-records" className={OVERLINE}>
				{copy.recordsTitle}
			</h2>
			<ul className="mt-2 divide-y divide-separator">
				{records.map((record, index) => (
					<li key={record.exerciseId}>
						<Link
							to="/progress"
							search={{ exercise: record.exerciseId }}
							className="grid grid-cols-[1fr_auto] items-center gap-3 py-2.5 text-sm"
						>
							<span className="min-w-0">
								<span className="block truncate text-text">
									{names.get(record.exerciseId) ?? ""}
								</span>
								<span className="block text-xs text-text-muted">
									{number(record.weight)} {record.unit} × {record.reps} ·{" "}
									{formatShortDate(locale, record.date)}
								</span>
							</span>
							<span
								className={cn(
									"text-right font-semibold tabular-nums",
									index === 0 ? "text-accent-ink" : "text-text",
								)}
							>
								{number(record.valueKg)} kg
								{index === 0 && (
									<span className="block text-xs font-medium">
										{copy.record}
									</span>
								)}
							</span>
						</Link>
					</li>
				))}
			</ul>
		</section>
	);
}

function WeightCard({ weight }: { weight: Overview["bodyWeight"] }) {
	const { locale, messages } = useI18n();
	const copy = messages.progress.overview;
	const number = useNumber();
	if (weight.latest === null) {
		return (
			<EmptyState
				icon={Scale}
				title={copy.noWeight}
				description={copy.noWeightBody}
				action={
					<Link
						to="/progress"
						search={{ view: "body" }}
						className="text-sm font-semibold text-accent-ink"
					>
						{copy.weighIn}
					</Link>
				}
			/>
		);
	}
	const kilos = weight.points.map((p) => toKg(p.weight, p.unit));
	const latest = toKg(weight.latest.weight, weight.latest.unit);
	const trend = kilos.length >= 2;
	const change = trend
		? Math.round((kilos[kilos.length - 1] - kilos[0]) * 10) / 10
		: 0;
	// The span the weigh-ins really cover, not the 6-week window (APP-2068).
	const spanOf = weightTrendSpan(
		weight.points[0]?.date ?? 0,
		weight.points[weight.points.length - 1]?.date ?? 0,
		deviceUtcOffsetMinutes,
	);
	const sameDay = spanOf.unit === "days" && spanOf.count === 0;
	const span = plural(locale, spanOf.count, copy.weightSpan[spanOf.unit]);
	return (
		<Link
			to="/progress"
			search={{ view: "body" }}
			className={cn(CARD, "block hover:bg-surface-2")}
		>
			<h2 id="progress-weight" className={OVERLINE}>
				{trend && spanOf.unit === "weeks" && spanOf.count >= 6
					? copy.weightTitle
					: copy.weightLatestTitle}
			</h2>
			<p className="mt-2 text-2xl font-bold tabular-nums text-text">
				{number(latest)} kg
			</p>
			<p className="text-xs text-text-muted">
				{trend
					? change < 0
						? fmt(sameDay ? copy.weightDownSameDay : copy.weightDown, {
								n: number(-change),
								span,
							})
						: change > 0
							? fmt(sameDay ? copy.weightUpSameDay : copy.weightUp, {
									n: number(change),
									span,
								})
							: sameDay
								? copy.weightSameSameDay
								: fmt(copy.weightSame, { span })
					: fmt(copy.weightSince, {
							date: formatShortDate(locale, weight.latest.date),
						})}
			</p>
			{trend && <Sparkline values={kilos} className="mt-3 h-12 w-full" />}
		</Link>
	);
}

/** A neutral trend line scaled to its own range; the last point as a dot. */
function Sparkline({
	values,
	className = "h-6 w-18",
}: {
	values: number[];
	className?: string;
}) {
	if (values.length < 2) return <span className={cn("block", className)} />;
	const min = Math.min(...values);
	const span = Math.max(...values) - min || 1;
	const points = values.map((v, i) => [
		(i / (values.length - 1)) * 100,
		28 - ((v - min) / span) * 24,
	]);
	const [lastX, lastY] = points[points.length - 1];
	return (
		<span aria-hidden="true" className={cn("relative block", className)}>
			<svg
				aria-hidden="true"
				viewBox="0 0 100 32"
				preserveAspectRatio="none"
				className="size-full"
			>
				<polyline
					points={points.map((p) => p.join(",")).join(" ")}
					fill="none"
					stroke="var(--text-muted)"
					strokeWidth={2}
					vectorEffect="non-scaling-stroke"
				/>
			</svg>
			<span
				className="absolute size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-text"
				style={{ left: `${lastX}%`, top: `${(lastY / 32) * 100}%` }}
			/>
		</span>
	);
}
