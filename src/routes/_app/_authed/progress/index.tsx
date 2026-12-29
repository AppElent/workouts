import { api } from "@convex/_generated/api";
import { deviceUtcOffsetMinutes } from "@foundry/core";
import type { ExerciseId } from "@foundry/core/exercises";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { ChevronLeft } from "lucide-react";
import {
	Bar,
	BarChart,
	CartesianGrid,
	Line,
	LineChart,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";
import { BodyMetricsPanel } from "#/components/progress/BodyMetricsPanel";
import {
	type ExerciseTrendPoint,
	exerciseTrend,
} from "#/components/progress/exerciseTrend";
import { ProgressExerciseList } from "#/components/progress/ProgressExerciseList";
import { ProgressOverview } from "#/components/progress/ProgressOverview";
import { useExercises } from "#/lib/exercises";
import { fmt, useI18n } from "#/lib/i18n";
import { formatShortDate, formatWeekLabel } from "#/lib/i18n/format";

type ProgressSearch = {
	view?: "exercises" | "body";
	exercise?: ExerciseId;
	/** Set when the exercise was opened from All exercises (APP-2050). */
	from?: "exercises";
	/** The All exercises search, kept for the way back. */
	q?: string;
};

export const Route = createFileRoute("/_app/_authed/progress/")({
	validateSearch: (search: Record<string, unknown>): ProgressSearch => ({
		view:
			search.view === "exercises" || search.view === "body"
				? search.view
				: undefined,
		exercise:
			typeof search.exercise === "string" && search.exercise
				? (search.exercise as ExerciseId)
				: undefined,
		from: search.from === "exercises" ? "exercises" : undefined,
		q: typeof search.q === "string" && search.q ? search.q : undefined,
	}),
	component: ProgressPage,
});

/**
 * Progress opens on the overview (APP-1222). `?view=exercises` is the
 * searchable list, `?exercise=` one exercise's charts, `?view=body` the
 * body metrics. An exercise opened from the list (`&from=exercises`) leads
 * back to the list with its search (APP-2050).
 */
function ProgressPage() {
	const { view, exercise, from, q } = Route.useSearch();
	const backToList = Boolean(exercise) && from === "exercises";
	const { messages } = useI18n();
	const t = messages.progress;
	const exercises = useExercises();
	const subtitle = exercise
		? exercises.find((e) => e._id === exercise)?.name
		: view === "body"
			? t.overview.body
			: view === "exercises"
				? t.exerciseList.title
				: undefined;

	return (
		<div className="p-4 md:p-6 max-w-4xl mx-auto">
			{exercise || view ? (
				<Link
					to="/progress"
					search={backToList ? { view: "exercises", q } : {}}
					className="mb-2 inline-flex items-center gap-1 text-sm font-semibold text-accent-ink"
				>
					<ChevronLeft size={16} aria-hidden="true" />
					{backToList ? t.exerciseList.title : t.overview.back}
				</Link>
			) : null}
			<h1 className="text-2xl font-bold text-text mb-4">
				{subtitle ?? t.title}
			</h1>
			{exercise ? (
				<ExerciseCharts exerciseId={exercise} />
			) : view === "exercises" ? (
				<ProgressExerciseList initialQuery={q} />
			) : view === "body" ? (
				<BodyMetricsPanel />
			) : (
				<ProgressOverview />
			)}
		</div>
	);
}

function ExerciseCharts({ exerciseId }: { exerciseId: ExerciseId }) {
	const { locale, messages } = useI18n();
	const t = messages.progress;
	const exercise = useExercises().find((e) => e._id === exerciseId);
	const ormRecords =
		useQuery(api.oneRepMaxes.listForExercise, { exerciseId }) ?? [];
	const history = useQuery(api.exercises.getHistory, { exerciseId }) ?? [];
	const volumeData = (
		useQuery(api.progress.weeklyVolume, {
			exerciseId,
			timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
			utcOffsetMinutes: deviceUtcOffsetMinutes(),
		}) ?? []
	).map((w) => ({ ...w, weekLabel: formatWeekLabel(locale, w.week) }));

	const ormChartData = exerciseTrend(ormRecords, history, exercise);
	const hasRecords = ormChartData.some((p) => p.record !== undefined);
	const hasSessions = ormChartData.some((p) => p.session !== undefined);

	const tooltipStyle = {
		contentStyle: {
			background: "var(--surface)",
			border: "1px solid var(--border-strong)",
			borderRadius: 8,
			color: "var(--text)",
			fontSize: 12,
		},
	};

	return (
		<div className="flex flex-col gap-6">
			<div className="rounded-xl bg-surface border border-border p-5">
				<h2 className="text-sm font-semibold text-text mb-1">{t.orm.title}</h2>
				<p className="text-xs text-text-muted mb-4">
					{hasSessions ? t.orm.trendNote : t.orm.note}
				</p>
				{ormChartData.length > 0 ? (
					<ResponsiveContainer width="100%" height={240}>
						<LineChart data={ormChartData}>
							<CartesianGrid strokeDasharray="3 3" stroke="var(--separator)" />
							<XAxis
								dataKey="date"
								type="number"
								scale="time"
								domain={["dataMin", "dataMax"]}
								tickFormatter={(date: number) => formatShortDate(locale, date)}
								tick={{ fill: "var(--text-muted)", fontSize: 11 }}
								axisLine={false}
								tickLine={false}
							/>
							<YAxis
								tick={{ fill: "var(--text-muted)", fontSize: 11 }}
								unit="kg"
								domain={["auto", "auto"]}
								axisLine={false}
								tickLine={false}
								width={48}
							/>
							<Tooltip
								{...tooltipStyle}
								labelFormatter={
									((date: number) =>
										formatShortDate(locale, date)) as unknown as never
								}
								formatter={
									((
										value: number | undefined,
										name: string,
										entry: { payload: ExerciseTrendPoint },
									) =>
										name === "record" && entry.payload.source
											? [
													fmt(t.orm.tooltip, {
														value: value ?? "",
														source: t.orm.source[entry.payload.source],
													}),
													t.orm.series,
												]
											: [
													fmt(t.volume.tooltip, { value: value ?? "" }),
													t.orm.sessionSeries,
												]) as unknown as never
								}
							/>
							{hasSessions ? (
								<Line
									type="linear"
									dataKey="session"
									connectNulls
									stroke="var(--text-muted)"
									strokeWidth={2}
									dot={{ fill: "var(--text-muted)", r: 2.5, strokeWidth: 0 }}
									activeDot={{ r: 4, fill: "var(--text-muted)" }}
								/>
							) : null}
							{hasRecords ? (
								<Line
									type="monotone"
									dataKey="record"
									connectNulls
									stroke={hasSessions ? "none" : "var(--accent-ink)"}
									strokeWidth={2}
									dot={{ fill: "var(--accent-ink)", r: 4, strokeWidth: 0 }}
									activeDot={{ r: 6, fill: "var(--accent-ink)" }}
								/>
							) : null}
						</LineChart>
					</ResponsiveContainer>
				) : (
					<p className="text-sm text-text-muted py-8 text-center">
						{t.orm.empty}
					</p>
				)}
			</div>

			<div className="rounded-xl bg-surface border border-border p-5">
				<h2 className="text-sm font-semibold text-text mb-1">
					{t.volume.title}
				</h2>
				<p className="text-xs text-text-muted mb-4">{t.volume.note}</p>
				{volumeData.length > 0 ? (
					<ResponsiveContainer width="100%" height={200}>
						<BarChart data={volumeData}>
							<CartesianGrid strokeDasharray="3 3" stroke="var(--separator)" />
							<XAxis
								dataKey="weekLabel"
								tick={{ fill: "var(--text-muted)", fontSize: 10 }}
								axisLine={false}
								tickLine={false}
							/>
							<YAxis
								tick={{ fill: "var(--text-muted)", fontSize: 11 }}
								unit="kg"
								axisLine={false}
								tickLine={false}
								width={52}
							/>
							<Tooltip
								{...tooltipStyle}
								formatter={
									((value: number | undefined) => [
										fmt(t.volume.tooltip, { value: value ?? "" }),
										t.volume.series,
										// biome-ignore lint/suspicious/noExplicitAny: Recharts formatter type mismatch
									]) as any
								}
							/>
							<Bar
								dataKey="volume"
								fill="var(--accent-ink)"
								radius={[4, 4, 0, 0]}
								maxBarSize={40}
							/>
						</BarChart>
					</ResponsiveContainer>
				) : (
					<p className="text-sm text-text-muted py-8 text-center">
						{t.volume.empty}
					</p>
				)}
			</div>
		</div>
	);
}
