import { api } from "@convex/_generated/api";
import {
	deviceUtcOffsetMinutes,
	type StrengthReferenceSource,
} from "@foundry/core";
import type { ExerciseId } from "@foundry/core/exercises";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { useState } from "react";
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
import { useExercises } from "#/lib/exercises";
import { fmt, useI18n, useMessages } from "#/lib/i18n";
import { formatShortDate, formatWeekLabel } from "#/lib/i18n/format";
import { cn } from "#/lib/utils";

export const Route = createFileRoute("/_app/_authed/progress/")({
	component: ProgressPage,
});

type ProgressTab = "exercises" | "body";

function ProgressPage() {
	const exercises = useExercises();
	const [selectedId, setSelectedId] = useState<ExerciseId | "">("");
	const [tab, setTab] = useState<ProgressTab>("exercises");
	const { progress: t } = useMessages();

	const tabs: { id: ProgressTab; label: string }[] = [
		{ id: "exercises", label: t.tabs.exercises },
		{ id: "body", label: t.tabs.body },
	];

	return (
		<div className="p-4 md:p-6 max-w-4xl mx-auto">
			<h1 className="text-2xl font-bold text-text mb-4">{t.title}</h1>

			<div className="flex border-b border-border mb-6">
				{tabs.map((tabItem) => (
					<button
						key={tabItem.id}
						type="button"
						onClick={() => setTab(tabItem.id)}
						className={cn(
							"flex-1 sm:flex-none sm:px-6 py-2.5 text-sm font-semibold transition-colors",
							tab === tabItem.id
								? "text-accent-ink border-b-2 border-accent-ink"
								: "text-text-muted hover:text-text",
						)}
					>
						{tabItem.label}
					</button>
				))}
			</div>

			{tab === "exercises" && (
				<>
					<div className="mb-6">
						<select
							aria-label={t.selectExerciseLabel}
							value={selectedId}
							onChange={(e) => setSelectedId(e.target.value as ExerciseId)}
							className="h-10 rounded-lg border border-border bg-surface px-3 text-sm text-text min-w-[240px] w-full sm:w-auto focus:outline-none focus:ring-1 focus:ring-accent-ink"
						>
							<option value="">{t.selectExercise}</option>
							{exercises.map((ex) => (
								<option key={ex._id} value={ex._id}>
									{ex.name}
								</option>
							))}
						</select>
					</div>

					{selectedId ? (
						<ExerciseCharts exerciseId={selectedId as ExerciseId} />
					) : (
						<div className="rounded-xl bg-surface border border-border p-10 text-center">
							<p className="text-text-muted text-sm">{t.selectHint}</p>
						</div>
					)}
				</>
			)}

			{tab === "body" && <BodyMetricsPanel />}
		</div>
	);
}

function ExerciseCharts({ exerciseId }: { exerciseId: ExerciseId }) {
	const { locale, messages } = useI18n();
	const t = messages.progress;
	const ormRecords =
		useQuery(api.oneRepMaxes.listForExercise, { exerciseId }) ?? [];
	const volumeData = (
		useQuery(api.progress.weeklyVolume, {
			exerciseId,
			utcOffsetMinutes: deviceUtcOffsetMinutes(),
		}) ?? []
	).map((w) => ({ ...w, weekLabel: formatWeekLabel(locale, w.week) }));

	const ormChartData = [...ormRecords]
		.sort((a, b) => a.date - b.date)
		.map((r) => ({
			date: formatShortDate(locale, r.date),
			value: r.value,
			source: r.source,
		}));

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
				<p className="text-xs text-text-muted mb-4">{t.orm.note}</p>
				{ormChartData.length > 0 ? (
					<ResponsiveContainer width="100%" height={240}>
						<LineChart data={ormChartData}>
							<CartesianGrid strokeDasharray="3 3" stroke="var(--separator)" />
							<XAxis
								dataKey="date"
								tick={{ fill: "var(--text-muted)", fontSize: 11 }}
								axisLine={false}
								tickLine={false}
							/>
							<YAxis
								tick={{ fill: "var(--text-muted)", fontSize: 11 }}
								unit="kg"
								axisLine={false}
								tickLine={false}
								width={48}
							/>
							<Tooltip
								{...tooltipStyle}
								formatter={
									((
										value: number | undefined,
										_: string,
										entry: { payload: { source: StrengthReferenceSource } },
									) => [
										fmt(t.orm.tooltip, {
											value: value ?? "",
											source: t.orm.source[entry.payload.source],
										}),
										t.orm.series,
										// biome-ignore lint/suspicious/noExplicitAny: Recharts formatter type mismatch
									]) as any
								}
							/>
							<Line
								type="monotone"
								dataKey="value"
								stroke="var(--accent-ink)"
								strokeWidth={2}
								dot={{ fill: "var(--accent-ink)", r: 4, strokeWidth: 0 }}
								activeDot={{ r: 6, fill: "var(--accent-ink)" }}
							/>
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
