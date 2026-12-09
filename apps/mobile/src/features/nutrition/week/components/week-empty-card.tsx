/**
 * An empty week is not a dead end (APP-1284): the "what's missing" card says
 * nothing is logged yet, shows the week before it (logged days and its
 * averages per logged day), and offers one action.
 */
import { NUTRIENT_UNITS } from "@foundry/core";
import { SymbolView } from "expo-symbols";
import { View } from "react-native";
import { plural, useI18n } from "../../../../i18n";
import { metrics, radius, spacing, useTokens } from "../../../../theme";
import { GhostButton, PrimaryButton } from "../../../../ui/button";
import { SkeletonBlock } from "../../../../ui/skeleton";
import { AppText } from "../../../../ui/text";
import { formatNutrientTotal } from "../../nutrient-amount";
import type { PreviousWeekSummary } from "../weekly-review";

export function WeekEmptyCard({
	current,
	previous,
	onLogToday,
	onOpenFirstDay,
}: {
	/** The current week offers "Log today"; an earlier week opens its Monday. */
	current: boolean;
	/** Undefined while the week before is still loading. */
	previous: PreviousWeekSummary | undefined;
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
				gap: spacing.md,
			}}
		>
			<View
				style={{
					width: 44,
					height: 44,
					borderRadius: 22,
					backgroundColor: colors.surface2,
					alignItems: "center",
					justifyContent: "center",
				}}
			>
				<SymbolView
					name={{ ios: "fork.knife", android: "restaurant", web: "restaurant" }}
					size={20}
					tintColor={colors.textMuted}
				/>
			</View>
			<View style={{ gap: spacing.xs }}>
				<AppText variant="heading" accessibilityRole="header">
					{current ? copy.emptyCurrentTitle : copy.emptyTitle}
				</AppText>
				<AppText variant="caption">
					{current ? copy.emptyCurrentBody : copy.emptyBody}
				</AppText>
			</View>
			<View
				style={{
					gap: spacing.sm,
					paddingTop: spacing.md,
					borderTopWidth: 0.5,
					borderTopColor: colors.separator,
				}}
			>
				{previous === undefined ? (
					<SkeletonBlock height={44} />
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
											`${t.nutrition.nutrients[average.nutrient]} ${formatNutrientTotal(average.nutrient, asTotal(average), locale, { unit: true })}`,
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
												{formatNutrientTotal(
													average.nutrient,
													asTotal(average),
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
			{current ? (
				<PrimaryButton label={copy.logToday} onPress={onLogToday} />
			) : (
				<GhostButton
					label={copy.emptyAction}
					onPress={onOpenFirstDay}
					style={{ alignSelf: "flex-start" }}
				/>
			)}
		</View>
	);
}

/** An average as a total, so it carries the "~" estimate marker. */
function asTotal(average: { value: number; qualified: boolean }) {
	return {
		amount: average.value,
		incomplete: false,
		qualified: average.qualified,
	};
}
