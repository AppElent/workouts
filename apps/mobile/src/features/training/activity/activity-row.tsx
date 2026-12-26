import { type ActivitySummary, formatDuration, plural } from "@foundry/core";
import { useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { dateLocale, useI18n } from "../../../i18n";
import { radius, spacing, useTokens } from "../../../theme";
import { SportIcon } from "../../../ui/coach";
import { AppText } from "../../../ui/text";
import { useLargeText } from "../../../ui/use-large-text";
import {
	BestEffortBadges,
	RecordBadge,
	useBestEffortBadges,
	useBestEffortLabels,
} from "../endurance/best-efforts";
import {
	formatEnduranceRate,
	formatKilometers,
} from "../endurance/endurance-format";

/**
 * One finished activity (APP-1225, row spec in APP-1219): the sport's tile and
 * tint, title, date · duration, and the key metric for its type: volume and
 * Sets for strength, distance and pace or speed for a run or ride. Records show
 * as the trophy badge. VoiceOver reads the row as one sentence. `grouped` puts
 * the row inside one shared card, with a separator after the first row.
 */
export function ActivityRow({
	item,
	grouped,
}: {
	item: ActivitySummary;
	grouped?: "first" | "after";
}) {
	const router = useRouter();
	const colors = useTokens();
	const large = useLargeText();
	const { locale, t } = useI18n();
	const copy = t.activity;
	const badges = useBestEffortBadges();
	const badgeLabels = useBestEffortLabels();
	const sport =
		item.sport === "strength" && item.hasWodResult ? "wod" : item.sport;
	const kind =
		sport === "wod"
			? t.training.wod
			: item.sport === "running"
				? copy.run
				: item.sport === "cycling"
					? copy.ride
					: copy.session;
	const title = item.title || kind;
	const date = new Date(item.occurredAt).toLocaleDateString(
		dateLocale(locale),
		{
			day: "numeric",
			month: "short",
			year: "numeric",
		},
	);
	const duration = formatDuration(item.durationSeconds, t.common.duration);
	const metric = activityMetric(item, locale, copy.setCount);
	const bestEfforts = badges.get(item.id) ?? [];
	const records =
		item.recordCount && item.recordCount > 0
			? plural(locale, item.recordCount, copy.recordCount)
			: null;
	const sentence = [
		title,
		title === kind ? null : kind,
		date,
		duration,
		...metric,
		records,
		...bestEfforts.map((effort) => badgeLabels.title[effort]),
		item.source === "appleHealth" ? t.appleHealth.sourceShort : null,
	]
		.filter(Boolean)
		.join(", ");
	const [primary, secondary] = metric;
	const metricBlock = primary ? (
		<View
			testID="activity-row-metric"
			style={
				large
					? { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }
					: { alignItems: "flex-end", gap: 2 }
			}
		>
			<AppText variant="label" style={{ color: colors.text }}>
				{primary}
			</AppText>
			{secondary ? <AppText variant="caption">{secondary}</AppText> : null}
		</View>
	) : null;
	return (
		<Pressable
			accessible
			accessibilityRole="button"
			accessibilityLabel={sentence}
			testID={`activity-row-${sport}`}
			onPress={() =>
				item.sport === "strength"
					? router.push({ pathname: "/summary", params: { id: item.id } })
					: router.push({
							pathname: "/endurance/[id]",
							params: { id: item.id },
						})
			}
			style={({ pressed }) => ({
				flexDirection: "row",
				alignItems: "center",
				gap: 12,
				padding: large ? spacing.sm : spacing.md,
				...(grouped
					? {
							borderTopWidth:
								grouped === "after" ? StyleSheet.hairlineWidth : 0,
							borderTopColor: colors.separator,
						}
					: {
							backgroundColor: colors.surface,
							borderRadius: radius.card,
							borderCurve: "continuous" as const,
						}),
				opacity: pressed ? 0.7 : 1,
			})}
		>
			<SportIcon sport={sport} size={40} />
			<View style={{ flex: 1, gap: 4 }}>
				<AppText
					variant={large ? "body" : "heading"}
					numberOfLines={large ? 2 : 1}
				>
					{title}
				</AppText>
				<AppText variant="caption">
					{date} · {duration}
					{item.source === "appleHealth"
						? ` · ${t.appleHealth.sourceShort}`
						: ""}
				</AppText>
				{large ? metricBlock : null}
				{records ? <RecordBadge label={records} /> : null}
				<BestEffortBadges kinds={bestEfforts} />
			</View>
			{large ? null : metricBlock}
		</Pressable>
	);
}

/** The key metric for an activity's type, main value first; empty when it has none. */
export function activityMetric(
	item: ActivitySummary,
	locale: string,
	setCount: { one: string; other: string },
): string[] {
	if (item.sport === "strength") {
		if (item.setCount === undefined || item.setCount === 0) return [];
		const sets = plural(locale, item.setCount, setCount);
		return item.volumeKg
			? [`${item.volumeKg.toLocaleString(locale)} kg`, sets]
			: [sets];
	}
	if (item.distanceMeters === undefined) return [];
	return [
		`${formatKilometers(item.distanceMeters, locale)} km`,
		formatEnduranceRate(
			item.sport,
			item.distanceMeters,
			item.durationSeconds,
			locale,
		),
	];
}
