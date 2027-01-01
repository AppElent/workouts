import { fmt, plural } from "@foundry/core";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { SymbolView } from "expo-symbols";
import { useRef, useState } from "react";
import { useWindowDimensions, View } from "react-native";
import { api } from "../../../convex/api";
import { useI18n } from "../../../i18n";
import { radius, spacing, useTokens } from "../../../theme";
import { PrimaryButton } from "../../../ui/button";
import { Eyebrow } from "../../../ui/coach";
import { TextAction } from "../../../ui/form";
import { Segmented } from "../../../ui/segmented";
import { SkeletonCard, SkeletonGroup } from "../../../ui/skeleton";
import { AppText } from "../../../ui/text";
import { useToast } from "../../../ui/toast";
import { useLargeText } from "../../../ui/use-large-text";
import { useScreenWrite } from "../../../ui/use-screen-write";
import {
	RATE_KEYS,
	type RateKey,
	rateKey,
	rateValue,
	shortDate,
	sparseText,
	trendText,
	weighInDaysTomorrow,
	windowText,
} from "./check-in-format";
import { type CheckIn, useCheckIn } from "./use-check-in";
import { WeighInField } from "./weigh-in-field";

/**
 * The weekly check-in (APP-1221, `designs/nutrition/check-in_final.md`).
 * On Home it shows only once there is a proposal to apply; on the weekly
 * review it shows in every state, saying what is missing.
 */
export function CheckInCard({ place }: { place: "home" | "week" }) {
	const { checkIn, today, utcOffsetMinutes } = useCheckIn();
	const loading = useI18n().t.nutrition.assistance.loading;
	if (checkIn === undefined)
		return place === "home" ? null : (
			<SkeletonGroup label={loading}>
				<SkeletonCard />
			</SkeletonGroup>
		);
	if (
		place === "home" &&
		(checkIn.estimate.status !== "ready" || checkIn.applied)
	)
		return null;
	return (
		<CheckInBody
			checkIn={checkIn}
			today={today}
			utcOffsetMinutes={utcOffsetMinutes}
		/>
	);
}

function CheckInBody({
	checkIn,
	today,
	utcOffsetMinutes,
}: {
	checkIn: CheckIn;
	today: string;
	utcOffsetMinutes: number;
}) {
	const colors = useTokens();
	const { locale, t } = useI18n();
	const copy = t.checkIn;
	const { estimate } = checkIn;
	const tomorrowWeighIns = weighInDaysTomorrow(checkIn);
	const weighInsNeeded =
		estimate.weighInDays +
		(estimate.status === "notEnoughData" ? estimate.missing.weighIns : 0);
	return (
		<View
			testID="check-in"
			style={{
				gap: spacing.md,
				padding: spacing.md,
				borderRadius: radius.cardLg,
				borderCurve: "continuous",
				backgroundColor: colors.surface,
			}}
		>
			<View
				style={{
					flexDirection: "row",
					flexWrap: "wrap",
					columnGap: spacing.sm,
					justifyContent: "space-between",
					alignItems: "baseline",
				}}
			>
				<Eyebrow>{copy.title}</Eyebrow>
				<AppText variant="caption">
					{windowText(estimate.from, estimate.to, locale, copy)}
				</AppText>
			</View>
			{estimate.status === "ready" ? (
				<Ready
					checkIn={checkIn}
					estimate={estimate}
					today={today}
					utcOffsetMinutes={utcOffsetMinutes}
				/>
			) : estimate.status === "unsteady" ? (
				<View style={{ gap: 2 }}>
					<AppText variant="body" style={{ fontWeight: "700" }}>
						{copy.unsteadyTitle}
					</AppText>
					<AppText variant="caption">{copy.unsteadyBody}</AppText>
				</View>
			) : (
				<>
					<View style={{ gap: 2 }}>
						<AppText variant="body" style={{ fontWeight: "700" }}>
							{copy.sparseTitle}
						</AppText>
						<AppText variant="caption">
							{sparseText(
								estimate.missing,
								checkIn.weighedInToday && tomorrowWeighIns !== null
									? Math.max(0, weighInsNeeded - tomorrowWeighIns)
									: null,
								locale,
								copy,
							)}
						</AppText>
					</View>
					<Progress
						label={copy.progressDays}
						count={estimate.completeDays}
						of={estimate.completeDays + estimate.missing.completeDays}
					/>
					<Progress
						label={copy.progressWeighIns}
						count={estimate.weighInDays}
						of={weighInsNeeded}
						pending={
							// Only a real gain: a weight leaving the window can cancel it.
							checkIn.weighedInToday &&
							estimate.missing.weighIns > 0 &&
							tomorrowWeighIns !== null &&
							tomorrowWeighIns > estimate.weighInDays
								? copy.pendingTomorrow
								: undefined
						}
					/>
					{checkIn.weighedInToday ? (
						<SavedToday weight={checkIn.todayWeight ?? null} />
					) : estimate.missing.weighIns > 0 ? (
						<WeighInField testID="check-in-weigh-in" />
					) : null}
				</>
			)}
		</View>
	);
}

function Ready({
	checkIn,
	estimate,
	today,
	utcOffsetMinutes,
}: {
	checkIn: CheckIn;
	estimate: Extract<CheckIn["estimate"], { status: "ready" }>;
	today: string;
	utcOffsetMinutes: number;
}) {
	const colors = useTokens();
	const { locale, t } = useI18n();
	const copy = t.checkIn;
	const toast = useToast();
	const write = useScreenWrite();
	const accept = useMutation(api.energyBalance.accept);
	const setGoalRate = useMutation(api.energyBalance.setGoalRate);
	// The last choice shows at once and wins: a tap while a save runs is saved
	// right after it instead of being dropped.
	const [chosenRate, setChosenRate] = useState<RateKey | null>(null);
	const latestRate = useRef<RateKey | null>(null);
	const savingRate = useRef(false);
	const chooseRate = async (key: RateKey) => {
		latestRate.current = key;
		setChosenRate(key);
		if (savingRate.current) return;
		savingRate.current = true;
		let saving = key;
		for (;;) {
			const goalRate = rateValue(saving);
			await write.run(copy.rateError, () => setGoalRate({ goalRate }), {
				key: "rate",
			});
			if (latestRate.current === null || latestRate.current === saving) break;
			saving = latestRate.current;
		}
		savingRate.current = false;
		setChosenRate(null);
	};
	const setDayCounted = useMutation(api.energyBalance.setDayCounted);
	const from = shortDate(checkIn.effectiveFrom, locale);
	const kcal = (value: number) => value.toLocaleString(locale);
	const apply = () =>
		write.run(
			copy.applyError,
			async () => {
				try {
					await accept({
						today,
						utcOffsetMinutes,
						proposedTarget: estimate.proposedTarget,
					});
				} catch (error) {
					// The estimate moved under the person: the card already shows the new one.
					if (
						error instanceof ConvexError &&
						error.data?.code === "operationConflict"
					) {
						toast.error(copy.changed);
						return false;
					}
					throw error;
				}
				return true;
			},
			{ key: "apply" },
		);
	return (
		<>
			<View>
				<AppText variant="caption">{copy.expenditure}</AppText>
				<AppText variant="heading">
					<AppText style={{ fontWeight: "800" }}>
						{kcal(estimate.expenditure)}
					</AppText>{" "}
					<AppText variant="caption">{copy.perDay}</AppText>
				</AppText>
			</View>
			<View style={{ gap: 2 }}>
				<AppText variant="secondary" style={{ color: colors.text }}>
					{copy.trend}{" "}
					<AppText style={{ fontWeight: "700" }}>
						{estimate.trendWeight.toLocaleString(locale, {
							minimumFractionDigits: 1,
							maximumFractionDigits: 1,
						})}{" "}
						kg
					</AppText>
					{" · "}
					{trendText(estimate.weeklyChangeKg, locale, copy)}
				</AppText>
				<AppText variant="caption">
					{fmt(copy.basis, {
						days: plural(locale, estimate.completeDays, copy.days),
						weighIns: plural(locale, estimate.weighInDays, copy.weighIns),
					})}
				</AppText>
			</View>
			{estimate.lowDays.length > 0 && !checkIn.applied ? (
				<View
					testID="check-in-low-days"
					style={{
						flexDirection: "row",
						gap: spacing.sm,
						padding: spacing.sm + 2,
						borderRadius: radius.lg,
						backgroundColor: colors.warnSoft,
					}}
				>
					<SymbolView
						name={{
							ios: "exclamationmark.triangle",
							android: "warning",
							web: "warning",
						}}
						size={14}
						tintColor={colors.warn}
					/>
					<View style={{ flex: 1, gap: 4, alignItems: "flex-start" }}>
						<AppText variant="caption" style={{ color: colors.text }}>
							{fmt(plural(locale, estimate.lowDays.length, copy.lowDays), {
								dates: estimate.lowDays
									.map((date) => shortDate(date, locale))
									.join(", "),
							})}
						</AppText>
						<TextAction
							label={copy.dontCount}
							onPress={() =>
								write.run(
									copy.countError,
									async () => {
										for (const date of estimate.lowDays)
											await setDayCounted({ date, counted: false });
									},
									{ key: "low-days" },
								)
							}
						/>
					</View>
				</View>
			) : null}
			{checkIn.applied ? (
				<Proposal
					label={`✓ ${fmt(copy.applied, { date: from })}`}
					// The saved goal: later logging moves the estimate, not the goal.
					value={kcal(checkIn.currentTarget ?? estimate.proposedTarget)}
				/>
			) : (
				<>
					<View style={{ gap: spacing.xs }}>
						<AppText variant="caption">{copy.goalRate}</AppText>
						<Segmented
							maxSegments={4}
							value={chosenRate ?? rateKey(checkIn.goalRate)}
							options={RATE_KEYS.map((key) => ({
								value: key,
								label: copy.rates[key],
								accessibilityLabel: copy.ratesSpoken[key],
							}))}
							onChange={(key) => void chooseRate(key)}
						/>
					</View>
					<Proposal
						label={copy.proposal}
						value={kcal(estimate.proposedTarget)}
						highlight
						note={
							checkIn.currentTarget === null
								? undefined
								: fmt(copy.now, { value: kcal(checkIn.currentTarget) })
						}
					/>
					{estimate.floored ? (
						<AppText variant="caption">
							{fmt(copy.floored, { value: kcal(estimate.proposedTarget) })}
						</AppText>
					) : null}
					<PrimaryButton
						testID="check-in-apply"
						label={fmt(copy.apply, { date: from })}
						onPress={apply}
						loading={write.isPending("apply")}
					/>
					<AppText variant="caption" style={{ textAlign: "center" }}>
						{copy.promise}
					</AppText>
				</>
			)}
		</>
	);
}

function Proposal({
	label,
	value,
	note,
	highlight = false,
}: {
	label: string;
	value: string;
	note?: string;
	highlight?: boolean;
}) {
	const colors = useTokens();
	return (
		<View
			testID="check-in-proposal"
			accessible
			accessibilityLabel={[label, `${value} kcal`, note]
				.filter(Boolean)
				.join(", ")}
			style={{
				flexDirection: "row",
				alignItems: "baseline",
				justifyContent: "space-between",
				flexWrap: "wrap",
				gap: spacing.sm,
				paddingHorizontal: spacing.md,
				paddingVertical: spacing.sm + 2,
				borderRadius: radius.lg,
				backgroundColor: colors.surface2,
			}}
		>
			<AppText variant="secondary" style={{ color: colors.text }}>
				{label}
			</AppText>
			<AppText variant="secondary" style={{ color: colors.text }}>
				<AppText
					variant="heading"
					style={{
						fontWeight: "800",
						color: highlight ? colors.accentInk : colors.text,
					}}
				>
					{value}
				</AppText>{" "}
				<AppText variant="caption">{note ? `kcal · ${note}` : "kcal"}</AppText>
			</AppText>
		</View>
	);
}

/**
 * Today's weight is saved but the estimate reads up to yesterday: say so,
 * so a 0 of 4 right after a first weigh-in does not ask for another one.
 */
function SavedToday({ weight }: { weight: number | null }) {
	const colors = useTokens();
	// The check grows with the text; at large sizes it sits above the text so
	// the line keeps the full width and "opgeslagen:" stays whole (APP-2363).
	const { fontScale } = useWindowDimensions();
	const large = useLargeText();
	const { locale, t } = useI18n();
	const copy = t.checkIn;
	const title =
		weight === null
			? copy.savedTodayNoValue
			: fmt(copy.savedToday, {
					value: weight.toLocaleString(locale, {
						minimumFractionDigits: 1,
						maximumFractionDigits: 1,
					}),
				});
	return (
		<View
			testID="check-in-saved-today"
			accessible
			accessibilityLabel={`${title}. ${copy.countsTomorrow}`}
			style={{
				flexDirection: large ? "column" : "row",
				gap: spacing.sm,
				padding: spacing.sm + 2,
				borderRadius: radius.lg,
				borderCurve: "continuous",
				backgroundColor: colors.surface2,
			}}
		>
			<SymbolView
				name={{
					ios: "checkmark.circle.fill",
					android: "check_circle",
					web: "check_circle",
				}}
				size={Math.round(16 * Math.max(1, fontScale))}
				tintColor={colors.accentInk}
			/>
			<View style={{ flex: large ? undefined : 1, gap: 2 }}>
				<AppText variant="secondary" style={{ color: colors.text }}>
					{title}
				</AppText>
				<AppText variant="caption">{copy.countsTomorrow}</AppText>
			</View>
		</View>
	);
}

function Progress({
	label,
	count,
	of,
	pending,
}: {
	label: string;
	count: number;
	of: number;
	/** What joins the count tomorrow, such as today's weigh-in. */
	pending?: string;
}) {
	const colors = useTokens();
	const { locale, t } = useI18n();
	const ofText = fmt(t.checkIn.ofCount, {
		count: count.toLocaleString(locale),
		of: of.toLocaleString(locale),
	});
	const text = pending ? `${ofText} · ${pending}` : ofText;
	return (
		<View
			accessible
			accessibilityLabel={`${label}, ${text}`}
			style={{ gap: 4 }}
		>
			<View
				style={{
					flexDirection: "row",
					flexWrap: "wrap",
					columnGap: spacing.sm,
					justifyContent: "space-between",
				}}
			>
				<AppText variant="caption">{label}</AppText>
				<AppText variant="caption">{text}</AppText>
			</View>
			<View
				style={{
					height: 6,
					borderRadius: 3,
					overflow: "hidden",
					backgroundColor: colors.surface3,
				}}
			>
				<View
					style={{
						height: "100%",
						width: `${Math.min(100, (count / Math.max(1, of)) * 100)}%`,
						backgroundColor: colors.accentFill,
					}}
				/>
			</View>
		</View>
	);
}
