import {
	type EnduranceSport,
	formatPace,
	rollingEnduranceRates,
	weeklyGoalProgress,
} from "@foundry/core";
import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";
import { dateLocale, fmt, useI18n } from "../../../i18n";
import { radius, spacing, type, useTokens } from "../../../theme";
import { Card } from "../../../ui/coach";
import { AppText } from "../../../ui/text";
import { TrendLine } from "../../../ui/trend-line";
import { useLargeText } from "../../../ui/use-large-text";
import { useBestEffortLabels, useBestEfforts } from "./best-efforts";
import { formatEnduranceRate, formatKilometers } from "./endurance-format";
import { rollingChange } from "./endurance-progress-model";

function CardTitle({
	title,
	action,
}: {
	title: string;
	action?: { label: string; onPress: () => void };
}) {
	const colors = useTokens();
	return (
		<View
			style={{
				flexDirection: "row",
				alignItems: "center",
				justifyContent: "space-between",
				flexWrap: "wrap",
				gap: spacing.sm,
			}}
		>
			<AppText variant="heading" accessibilityRole="header">
				{title}
			</AppText>
			{action ? (
				<Pressable
					accessibilityRole="button"
					onPress={action.onPress}
					hitSlop={8}
					style={{ minHeight: 44, justifyContent: "center" }}
				>
					<AppText style={{ color: colors.accent, fontWeight: "700" }}>
						{action.label}
					</AppText>
				</Pressable>
			) : null}
		</View>
	);
}

/** The current week against the sport's goal, or the total and a way to set one. */
export function WeeklyGoalCard({
	sport,
	distanceMeters,
	goalMeters,
	averageMeters,
}: {
	sport: EnduranceSport;
	distanceMeters: number;
	goalMeters: number | null;
	averageMeters: number;
}) {
	const { locale, t } = useI18n();
	const copy = t.enduranceProgress;
	const colors = useTokens();
	const router = useRouter();
	const openGoal = () =>
		router.push({
			pathname: "/endurance-goal",
			params: { sport, average: String(Math.round(averageMeters)) },
		});
	const done = formatKilometers(distanceMeters, locale);
	if (goalMeters === null)
		return (
			<Card style={{ gap: spacing.sm }}>
				<CardTitle title={copy.thisWeek} />
				<AppText style={{ ...type.metric, color: colors.text }}>
					{done}
					<AppText style={{ ...type.body, color: colors.textMuted }}>
						{" "}
						km
					</AppText>
				</AppText>
				<Pressable
					accessibilityRole="button"
					onPress={openGoal}
					style={{ minHeight: 44, justifyContent: "center" }}
				>
					<AppText style={{ color: colors.accent, fontWeight: "700" }}>
						{copy.setGoal} ›
					</AppText>
				</Pressable>
			</Card>
		);
	const goal = formatKilometers(goalMeters, locale);
	const progress = weeklyGoalProgress(distanceMeters, goalMeters);
	return (
		<Card style={{ gap: spacing.sm }}>
			<CardTitle
				title={copy.thisWeek}
				action={{ label: copy.change, onPress: openGoal }}
			/>
			<AppText
				style={{ ...type.metric, color: colors.text }}
				accessibilityLabel={fmt(copy.goalProgress, { done, goal })}
			>
				{done}
				<AppText style={{ ...type.body, color: colors.textMuted }}>
					{" "}
					{fmt(copy.ofGoal, { goal })}
				</AppText>
			</AppText>
			<View
				accessibilityRole="progressbar"
				accessibilityLabel={copy.goalTitle}
				accessibilityValue={{
					min: 0,
					max: 100,
					now: Math.round(progress.fraction * 100),
				}}
				style={{
					height: 10,
					borderRadius: radius.sm,
					backgroundColor: colors.surface2,
					overflow: "hidden",
				}}
			>
				<View
					style={{
						width: `${progress.fraction * 100}%`,
						height: "100%",
						borderRadius: radius.sm,
						backgroundColor: colors.accentInk,
					}}
				/>
			</View>
			<AppText variant="caption">
				{progress.reached
					? copy.reached
					: fmt(copy.toGo, {
							n: formatKilometers(progress.remainingMeters, locale),
						})}
			</AppText>
		</Card>
	);
}

type Week = {
	start: string;
	distanceMeters: number;
	durationSeconds: number;
};

/**
 * The 4-week rolling pace (runs, higher is faster) or speed (rides). `weeks`
 * holds the shown weeks plus the three before the first, oldest first.
 */
export function RollingRateCard({
	sport,
	weeks,
	label,
}: {
	sport: EnduranceSport;
	weeks: readonly Week[];
	label: (start: string) => string;
}) {
	const { locale, t } = useI18n();
	const copy = t.enduranceProgress;
	const colors = useTokens();
	const running = sport === "running";
	const { points, line } = rollingEnduranceRates(weeks, sport);
	const shown = weeks.slice(weeks.length - points.length);
	const latest = points.findLast((point) => point !== null) ?? null;
	const format = (value: number) =>
		running
			? (formatPace(value) ?? "—")
			: `${value.toLocaleString(locale, { maximumFractionDigits: 1 })} km/h`;
	const change = rollingChange(points, sport);
	return (
		<Card style={{ gap: spacing.sm }}>
			<CardTitle title={running ? copy.paceLine : copy.speedLine} />
			{line && latest !== null ? (
				<>
					<AppText style={{ ...type.metric, color: colors.text }}>
						{format(latest)}
					</AppText>
					{change ? (
						<AppText variant="caption">
							{change.faster ? "▲ " : "▼ "}
							{fmt(
								running
									? change.faster
										? copy.fasterPace
										: copy.slowerPace
									: change.faster
										? copy.fasterSpeed
										: copy.slowerSpeed,
								{
									n: change.amount.toLocaleString(locale),
									weeks: change.weeks,
								},
							)}
						</AppText>
					) : null}
					<TrendLine
						points={points.map((value, index) => ({
							// Higher is faster: a quicker pace plots higher.
							value: value === null ? null : running ? -value : value,
							label: label(shown[index].start),
						}))}
						summary={fmt(copy.lineSummary, {
							first: format(points.find((point) => point !== null) as number),
							last: format(latest),
						})}
					/>
					<AppText variant="caption">
						{running ? copy.paceNote : copy.speedNote}
					</AppText>
				</>
			) : (
				<AppText variant="body" style={{ color: colors.textMuted }}>
					{running ? copy.paceEmpty : copy.speedEmpty}
				</AppText>
			)}
		</Card>
	);
}

/** Whole-activity best efforts for the sport; hidden until one qualifies. */
export function BestEffortsCard({ sport }: { sport: EnduranceSport }) {
	const { locale, t } = useI18n();
	const copy = t.enduranceProgress;
	const colors = useTokens();
	const router = useRouter();
	const labels = useBestEffortLabels();
	const largeText = useLargeText();
	const efforts = useBestEfforts()?.filter((effort) =>
		sport === "running"
			? effort.kind !== "longestRide"
			: effort.kind === "longestRide",
	);
	if (!efforts?.length) return null;
	return (
		<Card style={{ gap: spacing.sm }}>
			<CardTitle title={copy.best} />
			{efforts.map((effort, index) => {
				const date = new Date(effort.occurredAt).toLocaleDateString(
					dateLocale(locale),
					{ day: "numeric", month: "short" },
				);
				const rate = formatEnduranceRate(
					sport,
					effort.distanceMeters,
					effort.durationSeconds,
					locale,
				);
				const distance = `${formatKilometers(effort.distanceMeters, locale)} km`;
				return (
					<Pressable
						key={effort.kind}
						accessibilityRole="button"
						onPress={() =>
							router.push({
								pathname: "/endurance/[id]",
								params: { id: effort.id },
							})
						}
						style={{
							// At accessibility sizes the value moves under the title.
							flexDirection: largeText ? "column" : "row",
							alignItems: largeText ? "stretch" : "flex-start",
							justifyContent: "space-between",
							gap: spacing.sm,
							paddingVertical: spacing.sm,
							borderTopWidth: index ? 1 : 0,
							borderTopColor: colors.separator,
						}}
					>
						<View style={{ flexShrink: 1, flexGrow: 1, gap: 2 }}>
							<AppText style={{ ...type.body, fontWeight: "700" }}>
								{labels.title[effort.kind]}
							</AppText>
							<AppText variant="caption">
								{sport === "running"
									? `${distance} · ${date}`
									: `${rate} · ${date}`}
							</AppText>
						</View>
						<AppText style={{ ...type.body, fontWeight: "800" }}>
							{sport === "running" ? rate : distance}
						</AppText>
					</Pressable>
				);
			})}
			{sport === "running" ? (
				<AppText variant="caption">{copy.bestNote}</AppText>
			) : null}
		</Card>
	);
}
