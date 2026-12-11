import type { Doc } from "@convex/_generated/dataModel";
import {
	bestScore,
	formatScore,
	prImprovement,
	scoreRank,
} from "@foundry/core";
import { Trophy } from "lucide-react";
import {
	Line,
	LineChart,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";
import { useI18n } from "#/lib/i18n";
import { formatShortDate } from "#/lib/i18n/format";

type WodType = Doc<"wods">["type"];

// Capped For Time ranks count reps up from this rank, far below any time.
const CAPPED_RANK_BASE = scoreRank("forTime", { timeCapped: true });
// Widest span of seconds, or of capped reps, that a tick can stand for.
const FOR_TIME_TICK_SPAN = 1_000_000;

/**
 * Y-axis tick label for a chart that plots `scoreRank`. For Time ranks are
 * negative seconds (faster sits higher), so they read back as a clock time.
 * Capped ranks read as `CAP+reps`, and ticks in the gap between the two stand
 * for no score, so they stay blank, as do ranks above zero (faster than 0:00).
 * Other types keep their raw value.
 */
export function wodRankTickFormatter(type: WodType): (rank: number) => string {
	if (type !== "forTime") return (rank) => String(rank);
	return (rank) => {
		if (rank > 0) return "";
		if (rank > -FOR_TIME_TICK_SPAN) {
			return formatScore("forTime", { timeSeconds: -rank });
		}
		const reps = rank - CAPPED_RANK_BASE;
		return Number.isInteger(reps) && reps >= 0 && reps < FOR_TIME_TICK_SPAN
			? formatScore("forTime", { timeCapped: true, reps })
			: "";
	};
}

/** Tooltip value for a For Time chart point: the formatted score, not the raw rank. */
export function wodTooltipValue(item: { payload?: unknown }): string {
	return (item.payload as { score: string }).score;
}

interface Props {
	type: Doc<"wods">["type"];
	results: Doc<"wodResults">[];
}

export function WodResultHistory({ type, results }: Props) {
	const { locale, messages } = useI18n();
	const t = messages.wods.history;
	if (results.length === 0) {
		return <p className="text-sm text-text-muted">{t.empty}</p>;
	}

	const best = bestScore(type, results);
	const chartData = results.map((r) => ({
		date: formatShortDate(locale, r.date),
		rank: scoreRank(type, r),
		score: formatScore(type, r),
	}));

	// "CAP+120" needs more room than "10:00".
	const forTimeAxisWidth = results.some((r) => r.timeCapped) ? 60 : 44;
	const yAxisWidth = type === "forTime" ? forTimeAxisWidth : 36;

	// Walk results oldest→newest, marking each new personal best and how much
	// it improved on the previous best.
	const prInfo = new Map<string, { improvement: string | null }>();
	const chronological = [...results].sort((a, b) => a.date - b.date);
	let prevBest: Doc<"wodResults"> | null = null;
	for (const r of chronological) {
		if (!prevBest) {
			prInfo.set(r._id, { improvement: null });
			prevBest = r;
			continue;
		}
		if (scoreRank(type, r) > scoreRank(type, prevBest)) {
			prInfo.set(r._id, { improvement: prImprovement(type, r, prevBest) });
			prevBest = r;
		}
	}

	return (
		<div className="flex flex-col gap-4">
			{best && (
				<div className="flex items-center justify-between rounded-xl bg-accent-dim border border-accent-ink/20 px-4 py-3">
					<div className="flex items-center gap-2">
						<Trophy size={16} className="text-accent-ink" />
						<span className="text-xs font-semibold text-accent-ink uppercase tracking-wide">
							{t.personalBest}
						</span>
					</div>
					<span className="text-lg font-bold text-text tabular-nums">
						{formatScore(type, best)}
						<span className="text-micro uppercase text-text-muted ml-1.5">
							{messages.wods.rxScaled[best.rxScaled]}
						</span>
					</span>
				</div>
			)}
			<div className="h-48 w-full">
				<ResponsiveContainer width="100%" height="100%">
					<LineChart data={chartData}>
						<XAxis dataKey="date" stroke="var(--text-muted)" fontSize={11} />
						<YAxis
							stroke="var(--text-muted)"
							fontSize={11}
							width={yAxisWidth}
							// Labels are whole seconds, so a fractional tick would misstate its time.
							allowDecimals={type !== "forTime"}
							tickFormatter={wodRankTickFormatter(type)}
						/>
						<Tooltip
							contentStyle={{
								background: "var(--surface)",
								border: "1px solid var(--border)",
								borderRadius: 8,
								fontSize: 12,
							}}
							formatter={
								type === "forTime"
									? (_value, _name, item) => [wodTooltipValue(item), t.result]
									: undefined
							}
						/>
						<Line
							type="monotone"
							dataKey="rank"
							stroke="var(--accent-ink)"
							strokeWidth={2}
							dot={{ r: 3 }}
						/>
					</LineChart>
				</ResponsiveContainer>
			</div>

			<div className="flex flex-col gap-2">
				{[...results]
					.sort((a, b) => b.date - a.date)
					.map((r) => {
						const pr = prInfo.get(r._id);
						return (
							<div
								key={r._id}
								className="flex items-center justify-between rounded-lg bg-surface-2 border border-border px-4 py-2.5"
							>
								<div className="flex items-center gap-2 flex-wrap">
									<span className="text-sm font-semibold text-text tabular-nums">
										{formatScore(type, r)}
									</span>
									<span className="text-micro uppercase text-text-muted">
										{messages.wods.rxScaled[r.rxScaled]}
									</span>
									{best && r._id === best._id && (
										<Trophy size={13} className="text-accent-ink" />
									)}
									{pr && (
										<span className="inline-flex items-center gap-1 text-micro font-bold uppercase tracking-wide text-accent-ink bg-accent-dim border border-accent-ink/30 rounded px-1.5 py-0.5">
											{t.pr}
											{pr.improvement ? ` ${pr.improvement}` : ""}
										</span>
									)}
								</div>
								<span className="text-xs text-text-muted">
									{new Intl.DateTimeFormat(locale, {
										day: "numeric",
										month: "short",
										year: "numeric",
									}).format(new Date(r.date))}
								</span>
							</div>
						);
					})}
			</div>
		</div>
	);
}
