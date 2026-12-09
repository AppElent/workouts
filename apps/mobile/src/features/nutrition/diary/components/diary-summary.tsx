/**
 * The nutrition day's hero, in the approved macro layout (APP-1219): the kcal
 * ring with eaten / goal and what is left, the macros as value / target on one
 * line with a bar, and one "All goals" row. The card keeps its shape with and
 * without goals: no calorie goal draws a dashed ring that says so and links to
 * Goals; a macro without a target shows only its value, without a bar.
 */
import {
	evaluateGoal,
	type GoalBounds,
	goalBounds,
	type NutrientKey,
	type NutrientTotal,
} from "@foundry/core";
import { Pressable, useWindowDimensions, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import type { NutrientGoal } from "../../../../data/nutrition-day";
import { fmt, useI18n } from "../../../../i18n";
import { radius, spacing, useTokens } from "../../../../theme";
import { AppText } from "../../../../ui/text";
import { outcome } from "../../day-goals/goal-presentation";
import {
	formatNutrientAmount,
	formatNutrientTotal,
} from "../../nutrient-amount";
import { MACRO_NUTRIENTS } from "../../use-nutrient-fields";

const RING = 104;
const STROKE = 9;
const RADIUS = (RING - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
/** From this text size on, the ring sits above the macros. */
const STACKED_FONT_SCALE = 1.35;

type RingState =
	| { kind: "noGoal" }
	| { kind: "empty" }
	| { kind: "incomplete" }
	| { kind: "over"; amount: number; approximate: boolean }
	| { kind: "left"; amount: number; approximate: boolean }
	| { kind: "status"; label: string };

export function DiarySummary({
	goals,
	totals,
	onOpen,
	onSetup,
}: {
	goals: NutrientGoal[];
	totals: Partial<Record<NutrientKey, NutrientTotal>>;
	onOpen: () => void;
	onSetup: () => void;
}) {
	const { t, locale } = useI18n();
	const copy = t.nutrition.diary.summary;
	const colors = useTokens();
	const stacked = useWindowDimensions().fontScale >= STACKED_FONT_SCALE;
	const groups = goalBounds(goals);
	const energy = groups.find((g) => g.nutrient === "energy");
	const total = totals.energy;
	const eaten = total?.amount ?? 0;
	const target = energy?.max ?? energy?.min;
	const kcal = (value: number, approximate = false) =>
		formatNutrientTotal(
			"energy",
			{ amount: value, incomplete: false, qualified: approximate },
			locale,
		);
	const ring = ringState(
		energy,
		total,
		target,
		energy ? outcome(colors, { t, locale }, energy, total).label : null,
	);
	const exceeded = groups.filter(
		(g) => g.max !== undefined && (totals[g.nutrient]?.amount ?? 0) > g.max,
	).length;
	const incomplete = groups.some((g) => totals[g.nutrient]?.incomplete);
	const ringText =
		ring.kind === "noGoal"
			? copy.noCalorieGoal
			: ring.kind === "empty"
				? copy.nothingYet
				: ring.kind === "incomplete"
					? t.nutrition.goals.incomplete
					: ring.kind === "over"
						? fmt(copy.over, { amount: kcal(ring.amount, ring.approximate) })
						: ring.kind === "left"
							? fmt(copy.left, { amount: kcal(ring.amount, ring.approximate) })
							: ring.label;
	const ringLabel =
		ring.kind === "noGoal" || target === undefined
			? fmt(copy.ringNoGoal, {
					name: t.nutrition.nutrients.energy,
					amount: formatNutrientTotal("energy", total, locale),
				})
			: fmt(copy.ringOf, {
					name: t.nutrition.nutrients.energy,
					amount: formatNutrientTotal("energy", total, locale),
					goal: kcal(target),
					status:
						ring.kind === "over"
							? fmt(copy.overSpoken, {
									amount: kcal(ring.amount, ring.approximate),
								})
							: ring.kind === "empty"
								? copy.nothingYetSpoken
								: ringText,
				});

	return (
		<View
			style={{
				backgroundColor: colors.surface,
				borderRadius: radius.contentCard,
				borderCurve: "continuous",
				overflow: "hidden",
			}}
		>
			<View
				// Remount on a live text-size change: Yoga keeps the stacked
				// column's width when switching back, and the macros overflow.
				key={stacked ? "stacked" : "side-by-side"}
				style={{
					padding: spacing.md,
					flexDirection: stacked ? "column" : "row",
					alignItems: stacked ? "stretch" : "center",
					gap: spacing.md,
				}}
			>
				<View style={{ alignItems: "center", gap: spacing.xs }}>
					<View
						accessible
						accessibilityLabel={ringLabel}
						testID="diary-kcal-ring"
						style={{
							width: RING,
							height: RING,
							alignItems: "center",
							justifyContent: "center",
						}}
					>
						<Svg width={RING} height={RING} style={{ position: "absolute" }}>
							{/* Keys: react-native-svg keeps a removed strokeDasharray on a
							    reused Circle, so the goal track would stay dashed. */}
							{ring.kind === "noGoal" ? (
								<Circle
									key="no-goal"
									cx={RING / 2}
									cy={RING / 2}
									r={RADIUS}
									fill="none"
									stroke={colors.textFaint}
									strokeWidth={2}
									strokeDasharray="4 5"
								/>
							) : (
								<>
									<Circle
										key="track"
										cx={RING / 2}
										cy={RING / 2}
										r={RADIUS}
										fill="none"
										stroke={colors.surface3}
										strokeWidth={STROKE}
									/>
									{target && eaten > 0 ? (
										<Circle
											cx={RING / 2}
											cy={RING / 2}
											r={RADIUS}
											fill="none"
											stroke={
												total?.incomplete
													? colors.textMuted
													: ring.kind === "over"
														? colors.warn
														: colors.accent
											}
											strokeWidth={STROKE}
											strokeLinecap="round"
											strokeDasharray={`${Math.min(1, eaten / target) * CIRCUMFERENCE} ${CIRCUMFERENCE}`}
											rotation={-90}
											origin={`${RING / 2},${RING / 2}`}
										/>
									) : null}
								</>
							)}
						</Svg>
						<AppText
							variant="stat"
							style={{ maxWidth: RING - 2 * STROKE - 8 }}
							adjustsFontSizeToFit
							numberOfLines={1}
							maxFontSizeMultiplier={1.4}
						>
							{formatNutrientTotal("energy", total, locale)}
						</AppText>
						<AppText
							variant="caption"
							numberOfLines={1}
							maxFontSizeMultiplier={1.4}
						>
							{target !== undefined
								? fmt(copy.ofTarget, { amount: kcal(target) })
								: "kcal"}
						</AppText>
					</View>
					<AppText
						variant="label"
						style={{
							textAlign: "center",
							maxWidth: stacked ? undefined : 130,
							color: ring.kind === "over" ? colors.warn : colors.textMuted,
						}}
					>
						{ringText}
					</AppText>
					{ring.kind === "noGoal" ? (
						<Pressable
							accessibilityRole="button"
							accessibilityLabel={copy.setGoal}
							onPress={onSetup}
							hitSlop={8}
							style={{ minHeight: 44, justifyContent: "center" }}
						>
							<AppText variant="label" style={{ color: colors.accent }}>
								{copy.setGoal} ›
							</AppText>
						</Pressable>
					) : null}
				</View>
				<View style={{ flex: stacked ? undefined : 1, gap: spacing.sm }}>
					<AppText variant="body" style={{ fontWeight: "700" }}>
						{copy.dailyNutrition}
					</AppText>
					{MACRO_NUTRIENTS.map((nutrient) => (
						<MacroRow
							key={nutrient}
							nutrient={nutrient}
							group={groups.find((g) => g.nutrient === nutrient)}
							total={totals[nutrient]}
						/>
					))}
				</View>
			</View>
			<Pressable
				accessibilityRole="button"
				onPress={onOpen}
				style={({ pressed }) => ({
					minHeight: 48,
					borderTopWidth: 0.5,
					borderTopColor: colors.separator,
					paddingHorizontal: spacing.md,
					flexDirection: "row",
					alignItems: "center",
					gap: spacing.sm,
					backgroundColor: pressed ? colors.surface2 : undefined,
				})}
			>
				<AppText style={{ flex: 1 }}>
					{groups.length ? copy.allGoals : copy.allNutrients}
				</AppText>
				{exceeded ? (
					<AppText
						variant="caption"
						style={{
							color: colors.warn,
							backgroundColor: colors.warnSoft,
							paddingHorizontal: 8,
							paddingVertical: 3,
							borderRadius: 10,
						}}
					>
						{fmt(copy.overTarget, { count: exceeded })}
					</AppText>
				) : incomplete ? (
					<AppText variant="caption">{t.nutrition.goals.incomplete}</AppText>
				) : null}
				<AppText>›</AppText>
			</Pressable>
		</View>
	);
}

/** What the ring says under it, from the calorie goal and what was eaten. */
function ringState(
	energy: GoalBounds | undefined,
	total: NutrientTotal | undefined,
	target: number | undefined,
	statusLabel: string | null,
): RingState {
	if (!energy) return { kind: "noGoal" };
	const evaluation = evaluateGoal(energy, total);
	if (evaluation.status === "noGoal") return { kind: "noGoal" };
	if (evaluation.status === "empty") return { kind: "empty" };
	if (evaluation.status === "exceeded")
		return {
			kind: "over",
			amount: evaluation.over ?? 0,
			approximate: evaluation.approximate,
		};
	if (evaluation.status === "incomplete") return { kind: "incomplete" };
	// What is left counts toward the goal the ring shows (max, else min), so
	// "1,000 / 2,200" with a 1,800–2,200 range reads "1,200 kcal left", and
	// "~ 1,200 kcal left" when the total includes estimates (APP-1219).
	if (target !== undefined) {
		const left = target - (total?.amount ?? 0);
		if (left > 0)
			return {
				kind: "left",
				amount: left,
				approximate: evaluation.approximate,
			};
	}
	return { kind: "status", label: statusLabel ?? "" };
}

/** "Protein 92 / 130 g" with a bar; without a target only "92 g", no bar. */
function MacroRow({
	nutrient,
	group,
	total,
}: {
	nutrient: NutrientKey;
	group: GoalBounds | undefined;
	total: NutrientTotal | undefined;
}) {
	const { t, locale } = useI18n();
	const copy = t.nutrition.diary.summary;
	const colors = useTokens();
	const name = t.nutrition.nutrients[nutrient];
	const target = group?.max ?? group?.min;
	const amount = total?.amount ?? 0;
	const over = group?.max !== undefined && amount > group.max;
	const overBy =
		over && group?.max !== undefined
			? formatNutrientAmount(nutrient, amount - group.max, locale)
			: null;
	const value = formatNutrientTotal(nutrient, total, locale);
	const spoken =
		target !== undefined
			? fmt(copy.macroOf, {
					name,
					amount: value,
					target: formatNutrientAmount(nutrient, target, locale),
				})
			: fmt(copy.macroValue, { name, amount: value });
	return (
		<View
			accessible
			accessibilityLabel={
				overBy
					? `${spoken}, ${fmt(copy.macroOverSpoken, { amount: overBy })}`
					: spoken
			}
			style={{ gap: 4 }}
		>
			<View
				style={{
					flexDirection: "row",
					flexWrap: "wrap",
					justifyContent: "space-between",
					alignItems: "baseline",
					columnGap: spacing.sm,
				}}
			>
				<AppText variant="label" style={{ color: colors.textMuted }}>
					{nutrient === "carbs" ? copy.carbsShort : name}
					{overBy ? (
						<AppText variant="label" style={{ color: colors.warn }}>
							{`  ${fmt(copy.macroOver, { amount: overBy })}`}
						</AppText>
					) : null}
				</AppText>
				<AppText
					variant="body"
					style={{
						fontWeight: "700",
						fontVariant: ["tabular-nums"],
						color: over ? colors.warn : colors.text,
					}}
				>
					{value}
					<AppText variant="caption">
						{target !== undefined
							? ` / ${formatNutrientAmount(nutrient, target, locale)} g`
							: " g"}
					</AppText>
				</AppText>
			</View>
			{target !== undefined ? (
				<View
					style={{
						height: 6,
						borderRadius: 3,
						backgroundColor: colors.surface3,
						overflow: "hidden",
					}}
				>
					<View
						style={{
							height: 6,
							borderRadius: 3,
							width: `${Math.min(100, (amount / target) * 100)}%`,
							backgroundColor: total?.incomplete
								? colors.textMuted
								: over
									? colors.warn
									: colors.accent,
						}}
					/>
				</View>
			) : null}
		</View>
	);
}
