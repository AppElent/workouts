import {
	type EnduranceSport,
	enduranceTotals,
	formatDuration,
	ROLLING_WEEKS,
	shiftIsoDate,
} from "@foundry/core";
import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { api } from "../../../convex/api";
import { useQuery } from "../../../convex/query-cache";
import { appleHealthAvailable } from "../../../data/apple-health";
import { isoDateToLocalDate } from "../../../dates/calendar-day";
import { dateLocale, useI18n } from "../../../i18n";
import { GhostButton } from "../../../ui/button";
import { BucketChart } from "../../../ui/chart";
import { StatBox } from "../../../ui/coach";
import { EmptyState } from "../../../ui/empty-state";
import { SkeletonCard, SkeletonGroup } from "../../../ui/skeleton";
import { AppText } from "../../../ui/text";
import { activityWeek, activityWeeks } from "../activity/activity-week";
import { useActivityPages } from "../activity/use-activity-pages";
import { formatEnduranceRate, formatKilometers } from "./endurance-format";
import {
	BestEffortsCard,
	RollingRateCard,
	WeeklyGoalCard,
} from "./endurance-progress-cards";
import { averageWeeklyMeters } from "./endurance-progress-model";

const SHOWN_WEEKS = 12;

export function EnduranceProgress({ sport }: { sport: EnduranceSport }) {
	const { locale, t } = useI18n();
	const copy = t.activity;
	const current = activityWeek();
	const [selected, setSelected] = useState(current.start);
	const [healthAvailable] = useState(appleHealthAvailable);
	const router = useRouter();
	const selectedWeek = activityWeek(selected);
	const first = activityWeek(shiftIsoDate(current.start, -77));
	// The rolling line reads the three weeks before the first shown week too.
	const rollingFrom = activityWeek(
		shiftIsoDate(first.start, -7 * (ROLLING_WEEKS - 1)),
	);
	const { items, loading } = useActivityPages(
		{ sport, from: rollingFrom.from, to: current.to },
		true,
	);
	const goals = useQuery(api.enduranceGoals.list, {});
	if (loading || goals === undefined)
		return (
			<SkeletonGroup label={copy.loading}>
				<SkeletonCard />
				<SkeletonCard lines={5} />
			</SkeletonGroup>
		);
	const allWeeks = activityWeeks(
		items,
		current.start,
		SHOWN_WEEKS + ROLLING_WEEKS - 1,
	);
	const weeks = allWeeks.slice(ROLLING_WEEKS - 1);
	const weekLabel = (start: string) =>
		isoDateToLocalDate(start).toLocaleDateString(dateLocale(locale), {
			day: "numeric",
			month: "short",
		});
	const totals = enduranceTotals(
		items.filter(
			(item) =>
				item.occurredAt >= selectedWeek.from &&
				item.occurredAt < selectedWeek.to,
		),
	);
	const points = weeks.map((week) => ({
		label: weekLabel(week.start),
		value: week.distanceMeters / 1000,
	}));
	return (
		<View style={{ gap: 16 }}>
			<View
				style={{
					flexDirection: "row",
					alignItems: "center",
					flexWrap: "wrap",
					gap: 12,
				}}
			>
				<GhostButton
					label={copy.previousWeek}
					disabled={selected <= first.start}
					onPress={() => setSelected(shiftIsoDate(selected, -7))}
				/>
				<GhostButton
					label={copy.nextWeek}
					disabled={selected >= current.start}
					onPress={() => setSelected(shiftIsoDate(selected, 7))}
				/>
			</View>
			<AppText variant="heading">
				{isoDateToLocalDate(selected).toLocaleDateString(dateLocale(locale), {
					day: "numeric",
					month: "long",
				})}{" "}
				–{" "}
				{isoDateToLocalDate(shiftIsoDate(selected, 6)).toLocaleDateString(
					dateLocale(locale),
					{ day: "numeric", month: "long", year: "numeric" },
				)}
			</AppText>
			{selected === current.start ? (
				<WeeklyGoalCard
					sport={sport}
					distanceMeters={totals.distanceMeters}
					goalMeters={goals[sport]}
					averageMeters={averageWeeklyMeters(weeks.slice(-5, -1))}
				/>
			) : null}
			<View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
				<StatBox value={String(totals.count)} label={copy.activities} />
				<StatBox
					value={formatKilometers(totals.distanceMeters, locale)}
					unit="km"
					label={copy.distance}
				/>
				<StatBox
					value={formatDuration(totals.durationSeconds, t.common.duration)}
					label={copy.duration}
				/>
			</View>
			<StatBox
				value={formatEnduranceRate(
					sport,
					totals.distanceMeters,
					totals.durationSeconds,
					locale,
				)}
				label={sport === "running" ? copy.pace : copy.speed}
			/>
			{totals.count === 0 ? (
				<EmptyState
					title={copy.weekEmpty}
					body={copy.weekEmptyBody}
					action={
						healthAvailable
							? {
									label: t.appleHealth.emptyLink,
									onPress: () => router.push("/apple-health"),
								}
							: undefined
					}
				/>
			) : null}
			<BucketChart title={copy.weeklyDistance} points={points} />
			<BucketChart
				title={copy.weeklyDuration}
				points={weeks.map((week, i) => ({
					label: points[i].label,
					value: week.durationSeconds / 60,
				}))}
			/>
			<RollingRateCard sport={sport} weeks={allWeeks} label={weekLabel} />
			<BestEffortsCard sport={sport} />
		</View>
	);
}
