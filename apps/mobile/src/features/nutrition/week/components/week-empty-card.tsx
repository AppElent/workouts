/**
 * An empty week is not a dead end (APP-1284): the "what's missing" card says
 * nothing is logged yet, shows the week before it (logged days and its
 * averages per logged day), and offers one action.
 */
import { NUTRIENT_UNITS } from "@foundry/core";
import { View } from "react-native";
import { plural, useI18n } from "../../../../i18n";
import { metrics, radius, spacing, useTokens } from "../../../../theme";
import { EmptyState } from "../../../../ui/empty-state";
import { SkeletonBlock } from "../../../../ui/skeleton";
import { AppText } from "../../../../ui/text";
import { formatNutrientAverage } from "../../nutrient-amount";
import type { PreviousWeekSummary } from "../weekly-review";

export function WeekEmptyCard({
	current,
	previous,
	previousOffline = false,
	onLogToday,
	onOpenFirstDay,
}: {
	/** The current week offers "Log today"; an earlier week opens its Monday. */
	current: boolean;
	/** Undefined while the week before is still loading. */
	previous: PreviousWeekSummary | undefined;
	/** The week before cannot load: offline, with nothing cached. */
	previousOffline?: boolean;
	onLogToday: () => void;
	onOpenFirstDay: () => void;
}) {
	const { t, locale } = useI18n();
	const copy = t.nutrition.week;
	const colors = useTokens();
	return (
		<View
			testID="week-empty-card"
			style={{
				backgroundColor: colors.surface,
				borderRadius: radius.contentCard,
				borderCurve: "continuous",
				padding: metrics.cardInset,
			}}
		>
			<EmptyState
				icon={{ ios: "fork.knife", android: "restaurant", web: "restaurant" }}
				title={current ? copy.emptyCurrentTitle : copy.emptyTitle}
				body={current ? copy.emptyCurrentBody : copy.emptyBody}
				action={
					current
						? { label: copy.logToday, onPress: onLogToday, prominent: true }
						: { label: copy.emptyAction, onPress: onOpenFirstDay }
				}
			>
				<View
					style={{
						gap: spacing.sm,
						paddingTop: spacing.md,
						borderTopWidth: 0.5,
						borderTopColor: colors.separator,
					}}
				>
					{previous === undefined ? (
						previousOffline ? (
							<AppText variant="caption">{copy.previousOffline}</AppText>
						) : (
							<SkeletonBlock height={44} />
						)
					) : (
						<>
							<AppText variant="label" style={{ color: colors.textMuted }}>
								{`${current ? copy.previousWeek : copy.weekBefore} · ${plural(locale, previous.loggedDays, copy.loggedDays)}`}
							</AppText>
							{previous.averages.length ? (
								<View
									accessible
									accessibilityLabel={`${copy.perDay}: ${previous.averages
										.map(
											(average) =>
												`${t.nutrition.nutrients[average.nutrient]} ${formatNutrientAverage(average.nutrient, average, locale, { unit: true })}`,
										)
										.join(", ")}`}
									style={{ gap: spacing.xs }}
								>
									<View
										style={{
											flexDirection: "row",
											flexWrap: "wrap",
											columnGap: spacing.lg,
											rowGap: spacing.sm,
										}}
									>
										{previous.averages.map((average) => (
											<View key={average.nutrient} style={{ minWidth: 64 }}>
												<AppText
													variant="body"
													style={{
														fontWeight: "700",
														fontVariant: ["tabular-nums"],
													}}
												>
													{formatNutrientAverage(
														average.nutrient,
														average,
														locale,
													)}
													<AppText variant="caption">
														{` ${NUTRIENT_UNITS[average.nutrient]}`}
													</AppText>
												</AppText>
												<AppText variant="caption">
													{t.nutrition.nutrients[average.nutrient]}
												</AppText>
											</View>
										))}
									</View>
									<AppText variant="caption">{copy.perDay}</AppText>
								</View>
							) : (
								<AppText variant="caption">{copy.previousEmpty}</AppText>
							)}
						</>
					)}
				</View>
			</EmptyState>
		</View>
	);
}
