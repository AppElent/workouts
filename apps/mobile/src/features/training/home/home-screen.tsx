import {
	enduranceTotals,
	fmt,
	formatDuration,
	formatDurationGap,
	type IsoDate,
	plural,
	shiftIsoDate,
} from "@foundry/core";
import { useRouter } from "expo-router";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useActiveSession } from "../../../data/session-data";
import { isoDateToLocalDate } from "../../../dates/calendar-day";
import { useToday } from "../../../dates/use-today";
import { dateLocale, useI18n } from "../../../i18n";
import { radius, spacing, useTokens } from "../../../theme";
import { GhostButton, PrimaryButton } from "../../../ui/button";
import { Card, Eyebrow } from "../../../ui/coach";
import { EmptyState } from "../../../ui/empty-state";
import { TextAction } from "../../../ui/form";
import {
	SkeletonCard,
	SkeletonGroup,
	SkeletonList,
} from "../../../ui/skeleton";
import { AppText, TextScaleCap } from "../../../ui/text";
import { useLargeText } from "../../../ui/use-large-text";
import { CheckInCard } from "../../nutrition/check-in/check-in-card";
import { useCheckIn } from "../../nutrition/check-in/use-check-in";
import { WeighInField } from "../../nutrition/check-in/weigh-in-field";
import { ActivityRow } from "../activity/activity-row";
import { activityWeek } from "../activity/activity-week";
import { useActivityPages } from "../activity/use-activity-pages";
import { formatKilometers } from "../endurance/endurance-format";
import { NextUpCard } from "../rotation/next-up-card";

/**
 * Home (APP-1225): cards in a fixed order, each only when it applies: the
 * active session or Start, Next up when a rotation is available and no
 * session is active, the weekly check-in when it has a proposal, this week,
 * and recent activities. New accounts get a standalone weigh-in instead
 * of an empty week card. At large text sizes, keep the idle week comparison
 * in view directly below Start, before the optional cards.
 */
export function HomeScreen() {
	const colors = useTokens();
	const { locale, t } = useI18n();
	const copy = t.activity;
	const large = useLargeText();
	const active = useActiveSession();
	const today = useToday();
	const recent = useActivityPages({ limit: 4, work: true });
	const fresh = !recent.loading && recent.items.length === 0;
	const weekFirst = large && active === null && !fresh;
	const week = fresh ? (
		<StandaloneWeighIn />
	) : (
		<WeekCard key="week" today={today} />
	);
	return (
		<ScrollView
			testID="home-screen"
			// Save under the weigh-in takes the first tap with the keyboard open.
			keyboardShouldPersistTaps="handled"
			contentInsetAdjustmentBehavior="automatic"
			automaticallyAdjustKeyboardInsets
			style={{ flex: 1, backgroundColor: colors.bg }}
			contentContainerStyle={{
				padding: 20,
				gap: large ? spacing.sm : 20,
				paddingBottom: 32,
			}}
		>
			{!large && (
				<View style={{ gap: 4 }}>
					<AppText variant="caption">
						{isoDateToLocalDate(today).toLocaleDateString(dateLocale(locale), {
							weekday: "long",
							day: "numeric",
							month: "long",
						})}
					</AppText>
					<AppText variant="title" accessibilityRole="header">
						{copy.ready}
					</AppText>
				</View>
			)}
			{active === undefined ? (
				<SkeletonGroup label={copy.loading}>
					<SkeletonCard />
				</SkeletonGroup>
			) : active ? (
				<ActiveSessionCard id={active._id} name={active.name} />
			) : (
				<TextScaleCap.Provider value={1.75}>
					<StartCard />
				</TextScaleCap.Provider>
			)}
			{weekFirst && week}
			<NextUpCard />
			<CheckInCard place="home" />
			{!weekFirst && week}
			<View style={{ gap: 12 }}>
				<Eyebrow>{copy.recent}</Eyebrow>
				{recent.loading ? (
					<SkeletonGroup label={copy.loading}>
						<SkeletonList rows={4} />
					</SkeletonGroup>
				) : fresh ? (
					<EmptyState title={copy.emptyTitle} body={copy.emptyBody} />
				) : (
					<>
						<View
							style={{
								backgroundColor: colors.surface,
								borderRadius: radius.cardLg,
								borderCurve: "continuous",
								overflow: "hidden",
							}}
						>
							<TextScaleCap.Provider value={2}>
								{recent.items.map((item, index) => (
									<ActivityRow
										key={`${item.sport}:${item.id}`}
										item={item}
										grouped={index > 0 ? "after" : "first"}
									/>
								))}
							</TextScaleCap.Provider>
						</View>
						<SeeAll />
					</>
				)}
			</View>
		</ScrollView>
	);
}

function ActiveSessionCard({ id, name }: { id: string; name?: string }) {
	const router = useRouter();
	const copy = useI18n().t.activity;
	return (
		<Card style={{ gap: spacing.sm }}>
			<Eyebrow>{copy.inProgress}</Eyebrow>
			<AppText variant="heading">{name || copy.session}</AppText>
			<PrimaryButton
				label={copy.resume}
				onPress={() => router.push({ pathname: "/session", params: { id } })}
			/>
		</Card>
	);
}

/** The one Start action on Home; Start activity also logs a run or ride. */
function StartCard() {
	const router = useRouter();
	const copy = useI18n().t.activity;
	return (
		<View testID="home-start" style={{ gap: spacing.sm }}>
			<PrimaryButton
				label={copy.startActivity}
				onPress={() => router.push("/start-activity")}
			/>
			<View style={{ alignSelf: "center" }}>
				<TextAction
					label={`${copy.pickRoutine} ›`}
					onPress={() => router.navigate("/train")}
				/>
			</View>
		</View>
	);
}

/**
 * This week against last week: activities, time and distance, one delta. Below
 * it, today's weigh-in field while that weigh-in is missing (APP-1221).
 */
function WeekCard({ today }: { today: IsoDate }) {
	const router = useRouter();
	const { checkIn } = useCheckIn();
	const colors = useTokens();
	const { locale, t } = useI18n();
	const copy = t.activity;
	const large = useLargeText();
	const week = activityWeek(today);
	const previous = activityWeek(shiftIsoDate(today, -7));
	const current = useActivityPages({ from: week.from, to: week.to }, true);
	const last = useActivityPages({ from: previous.from, to: previous.to }, true);
	if (current.loading)
		return (
			<SkeletonGroup label={copy.loading}>
				<SkeletonCard />
			</SkeletonGroup>
		);
	const totals = enduranceTotals(current.items);
	const values = [
		plural(locale, totals.count, copy.activityCount),
		formatDuration(totals.durationSeconds, t.common.duration),
		totals.distanceMeters > 0
			? `${formatKilometers(totals.distanceMeters, locale)} km`
			: null,
	].filter((value): value is string => value !== null);
	const delta = last.loading
		? null
		: weekDelta(
				totals.durationSeconds,
				enduranceTotals(last.items).durationSeconds,
				copy,
				t.common.duration,
			);
	return (
		<View
			style={{
				borderRadius: radius.cardLg,
				borderCurve: "continuous",
				backgroundColor: colors.surface,
				overflow: "hidden",
			}}
		>
			<TextScaleCap.Provider value={2}>
				<Pressable
					testID="home-week"
					accessibilityRole="button"
					accessibilityLabel={[
						copy.thisWeek,
						totals.count === 0
							? `${copy.weekNothingTitle} ${copy.weekNothingBody}`
							: values.join(", "),
						delta,
					]
						.filter(Boolean)
						.join(". ")}
					onPress={() => router.push("/activity-history")}
					style={({ pressed }) => ({
						gap: spacing.sm,
						padding: spacing.md,
						opacity: pressed ? 0.7 : 1,
					})}
				>
					<View
						style={{ flexDirection: "row", justifyContent: "space-between" }}
					>
						<Eyebrow>{copy.thisWeek}</Eyebrow>
						<AppText variant="caption">›</AppText>
					</View>
					{totals.count === 0 ? (
						<View style={{ gap: 2 }}>
							<AppText variant="body">{copy.weekNothingTitle}</AppText>
							<AppText variant="caption">{copy.weekNothingBody}</AppText>
						</View>
					) : (
						<AppText variant={large ? "body" : "heading"}>
							{values.join(" · ")}
						</AppText>
					)}
					{delta ? (
						<AppText variant="caption" style={{ color: colors.text }}>
							{delta}
						</AppText>
					) : null}
				</Pressable>
			</TextScaleCap.Provider>
			{checkIn && !checkIn.weighedInToday ? (
				<View
					style={{
						marginHorizontal: spacing.md,
						paddingVertical: spacing.md,
						borderTopWidth: StyleSheet.hairlineWidth,
						borderTopColor: colors.border,
					}}
				>
					<WeighInField testID="home-weigh-in" />
				</View>
			) : null}
		</View>
	);
}

/**
 * Today's weigh-in for an account without Activities, which has no week card
 * to carry it (APP-1221). Shown only while today's weight is missing.
 */
function StandaloneWeighIn() {
	const colors = useTokens();
	const { checkIn } = useCheckIn();
	if (!checkIn || checkIn.weighedInToday) return null;
	return (
		<View
			style={{
				backgroundColor: colors.surface,
				borderRadius: radius.cardLg,
				borderCurve: "continuous",
				padding: spacing.md,
			}}
		>
			<WeighInField testID="home-weigh-in" />
		</View>
	);
}

/** The absolute change in time trained, neutral, in words (APP-1219 delta rule). */
export function weekDelta(
	thisWeekSeconds: number,
	lastWeekSeconds: number,
	copy: { weekUp: string; weekDown: string; weekSame: string },
	units: Parameters<typeof formatDurationGap>[1],
): string | null {
	if (lastWeekSeconds === 0 && thisWeekSeconds === 0) return null;
	const diff = thisWeekSeconds - lastWeekSeconds;
	// "Same" only when the two weeks read the same at the precision shown.
	if (
		formatDuration(thisWeekSeconds, units) ===
		formatDuration(lastWeekSeconds, units)
	)
		return copy.weekSame;
	return fmt(diff > 0 ? copy.weekUp : copy.weekDown, {
		value: formatDurationGap(diff, units),
	});
}

function SeeAll() {
	const router = useRouter();
	const copy = useI18n().t.activity;
	return (
		<GhostButton
			label={copy.seeAll}
			onPress={() => router.push("/activity-history")}
		/>
	);
}
