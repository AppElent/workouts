import {
	deviceUtcOffsetMinutes,
	fmt,
	isoDateAt,
	plural,
	toKg,
	weightTrendSpan,
} from "@foundry/core";
import type { FunctionReturnType } from "convex/server";
import { type Href, useRouter } from "expo-router";
import type { ReactNode } from "react";
import { useCallback, useMemo, useState } from "react";
import {
	type LayoutChangeEvent,
	Pressable,
	ScrollView,
	StyleSheet,
	View,
} from "react-native";
import { api } from "../../../convex/api";
import { useQuery } from "../../../convex/query-cache";
import { useExercises } from "../../../data/exercises";
import { dateLocale, localizeDecimal, useI18n } from "../../../i18n";
import {
	radius,
	spacing,
	type Tokens,
	useThemedStyles,
	useTokens,
} from "../../../theme";
import { SportIcon } from "../../../ui/coach";
import { EmptyState } from "../../../ui/empty-state";
import { SkeletonGroup, SkeletonList } from "../../../ui/skeleton";
import { AppText } from "../../../ui/text";
import { useLargeText } from "../../../ui/use-large-text";
import { Sparkline } from "./sparkline";

type Overview = FunctionReturnType<typeof api.progress.overview>;

/** One decimal at most, in the reader's locale: 122.5 → "122,5". */
function useNumber() {
	const { locale } = useI18n();
	return (value: number) =>
		localizeDecimal(String(Math.round(value * 10) / 10), locale);
}

/**
 * What Progress opens on (APP-1222, designs/app/progress-overview_final.md):
 * working sets per muscle group, estimated-1RM trends of the most-trained
 * lifts, recent records, the weight trend and links to Body, Running and
 * Cycling. An account with nothing logged sees one empty state.
 */
export function ProgressScreen() {
	const styles = useThemedStyles(createStyles);
	const router = useRouter();
	const { t } = useI18n();
	const copy = t.progress.overview;
	const offset = deviceUtcOffsetMinutes();
	const overview = useQuery(api.progress.overview, {
		today: isoDateAt(Date.now(), offset),
		timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
		utcOffsetMinutes: offset,
	});

	let content: ReactNode;
	if (overview === undefined) {
		content = (
			<SkeletonGroup label={t.progress.loading}>
				<SkeletonList rows={4} />
			</SkeletonGroup>
		);
	} else if (
		!overview.hasStrength &&
		!overview.hasEndurance &&
		overview.bodyWeight.latest === null
	) {
		content = (
			<View style={styles.card} testID="progress-empty">
				<EmptyState
					icon={{ ios: "chart.bar", android: "bar_chart", web: "bar_chart" }}
					title={copy.emptyTitle}
					body={copy.emptyBody}
					action={{
						label: copy.start,
						onPress: () => router.push("/start-activity"),
						prominent: true,
					}}
				/>
			</View>
		);
	} else {
		content = (
			<>
				{overview.hasStrength ? (
					<>
						<MuscleGroupCard groups={overview.muscleGroups} />
						{overview.topLifts.length > 0 ? (
							<LiftsCard lifts={overview.topLifts} />
						) : null}
						{overview.records.length > 0 ? (
							<RecordsCard records={overview.records} />
						) : null}
					</>
				) : (
					<View style={styles.card}>
						<EmptyState
							icon={{
								ios: "dumbbell",
								android: "fitness_center",
								web: "fitness_center",
							}}
							title={copy.noStrengthTitle}
							body={copy.noStrengthBody}
						/>
					</View>
				)}
				{overview.hasStrength && overview.topLifts.length > 0 ? null : (
					<AllExercisesCard />
				)}
				<WeightCard weight={overview.bodyWeight} />
				<LinkTiles />
			</>
		);
	}

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			style={styles.root}
			contentContainerStyle={styles.content}
			showsVerticalScrollIndicator={false}
		>
			{content}
		</ScrollView>
	);
}

/** A card the whole of which opens `href`, with its subject as an overline. */
function TapCard({
	title,
	href,
	label,
	children,
	footer,
}: {
	title: string;
	href?: Href;
	label?: string;
	children: ReactNode;
	footer?: ReactNode;
}) {
	const styles = useThemedStyles(createStyles);
	const router = useRouter();
	const head = (
		<View style={styles.head}>
			<AppText variant="overline" style={styles.overline}>
				{title}
			</AppText>
			{href ? <Chevron /> : null}
		</View>
	);
	return (
		<View style={styles.card}>
			{href ? (
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={label ?? title}
					onPress={() => router.push(href)}
					style={({ pressed }) => [styles.tapArea, pressed && styles.pressed]}
				>
					{head}
					{children}
				</Pressable>
			) : (
				<>
					{head}
					{children}
				</>
			)}
			{footer}
		</View>
	);
}

function Chevron() {
	const styles = useThemedStyles(createStyles);
	return (
		<AppText
			variant="secondary"
			style={styles.chevron}
			importantForAccessibility="no"
			accessibilityElementsHidden
		>
			›
		</AppText>
	);
}

function MuscleGroupCard({ groups }: { groups: Overview["muscleGroups"] }) {
	const styles = useThemedStyles(createStyles);
	const { t } = useI18n();
	const copy = t.progress.overview;
	const number = useNumber();
	const large = useLargeText();
	const [valueWidth, onValueLayout] = useWidestLayout();
	const scale = Math.max(1, ...groups.flatMap((g) => [g.sets, g.average]));
	return (
		<TapCard title={copy.muscleTitle}>
			{groups.every((group) => group.sets === 0) ? (
				<AppText variant="secondary" style={styles.muted}>
					{copy.noSetsThisWeek}
				</AppText>
			) : null}
			{groups.map((group) => {
				const name = copy.groups[group.group];
				const bar = (
					<View style={styles.track}>
						<View
							style={[styles.fill, { width: `${(group.sets / scale) * 100}%` }]}
						/>
						<View
							style={[
								styles.average,
								{ left: `${(group.average / scale) * 100}%` },
							]}
						/>
					</View>
				);
				return (
					<View
						key={group.group}
						accessible
						accessibilityLabel={fmt(copy.muscleRow, {
							group: name,
							sets: group.sets,
							average: number(group.average),
						})}
						style={large ? styles.muscleStack : styles.muscleRow}
					>
						<View style={large ? styles.muscleHead : styles.muscleName}>
							<AppText variant="label" style={styles.text}>
								{name}
							</AppText>
							{large ? (
								<MuscleValue sets={group.sets} average={group.average} />
							) : null}
						</View>
						{large ? bar : <View style={styles.flex}>{bar}</View>}
						{large ? null : (
							<MuscleValue
								testID={`muscle-value-${group.group}`}
								sets={group.sets}
								average={group.average}
								minWidth={valueWidth}
								onLayout={onValueLayout}
							/>
						)}
					</View>
				);
			})}
			<AppText variant="footnote">{copy.averageNote}</AppText>
		</TapCard>
	);
}

function MuscleValue({
	testID,
	sets,
	average,
	minWidth,
	onLayout,
}: {
	testID?: string;
	sets: number;
	average: number;
	minWidth?: number;
	onLayout?: (event: LayoutChangeEvent) => void;
}) {
	const styles = useThemedStyles(createStyles);
	const { t } = useI18n();
	const number = useNumber();
	return (
		<View
			testID={testID}
			style={[styles.value, { minWidth }]}
			onLayout={onLayout}
		>
			<AppText variant="label" style={styles.strong}>
				{String(sets)}
			</AppText>
			<AppText variant="caption">
				{fmt(t.progress.overview.average, { n: number(average) })}
			</AppText>
		</View>
	);
}

/**
 * The way to the exercise list when no lift qualifies for the trend card
 * (bodyweight training only, or nothing loaded in 12 weeks).
 */
function AllExercisesCard() {
	const styles = useThemedStyles(createStyles);
	const router = useRouter();
	const { t } = useI18n();
	return (
		<View style={styles.card}>
			<Pressable
				accessibilityRole="button"
				onPress={() => router.push("/progress/exercises")}
				style={styles.footer}
			>
				<AppText variant="control" style={styles.action}>
					{t.progress.overview.allExercises}
				</AppText>
			</Pressable>
		</View>
	);
}

function LiftsCard({ lifts }: { lifts: Overview["topLifts"] }) {
	const styles = useThemedStyles(createStyles);
	const router = useRouter();
	const { t } = useI18n();
	const copy = t.progress.overview;
	const number = useNumber();
	const large = useLargeText();
	const names = useExerciseNames();
	return (
		<TapCard
			title={copy.liftsTitle}
			footer={
				<Pressable
					accessibilityRole="button"
					onPress={() => router.push("/progress/exercises")}
					style={styles.footer}
				>
					<AppText variant="control" style={styles.action}>
						{copy.allExercises}
					</AppText>
				</Pressable>
			}
		>
			{lifts.map((lift, index) => {
				const values = lift.points.map((point) => point.valueKg);
				const latest = values[values.length - 1] ?? 0;
				const change = Math.round((latest - (values[0] ?? latest)) * 10) / 10;
				const delta =
					values.length < 2
						? null
						: change > 0
							? fmt(copy.up, { n: number(change) })
							: change < 0
								? fmt(copy.down, { n: number(-change) })
								: copy.same;
				const spoken =
					change > 0
						? fmt(copy.changeUp, { n: number(change) })
						: change < 0
							? fmt(copy.changeDown, { n: number(-change) })
							: copy.changeSame;
				const name = names.get(lift.exerciseId) ?? "";
				return (
					<Pressable
						key={lift.exerciseId}
						accessibilityRole="button"
						accessibilityLabel={fmt(copy.liftRow, {
							name,
							value: number(latest),
							change: spoken,
						})}
						onPress={() =>
							router.push({
								pathname: "/exercise/[id]",
								params: { id: lift.exerciseId },
							})
						}
						style={({ pressed }) => [
							large ? styles.liftStack : styles.liftRow,
							index > 0 && styles.separated,
							pressed && styles.pressed,
						]}
					>
						<AppText variant="label" style={[styles.text, styles.flex]}>
							{name}
						</AppText>
						{large ? null : (
							<Sparkline values={values} width={72} height={24} />
						)}
						<View style={styles.value}>
							<AppText variant="label" style={styles.strong}>
								{`${number(latest)} kg`}
							</AppText>
							{delta ? <AppText variant="caption">{delta}</AppText> : null}
						</View>
						{large ? <Sparkline values={values} height={28} /> : null}
					</Pressable>
				);
			})}
		</TapCard>
	);
}

function RecordsCard({ records }: { records: Overview["records"] }) {
	const styles = useThemedStyles(createStyles);
	const router = useRouter();
	const { t, locale } = useI18n();
	const copy = t.progress.overview;
	const number = useNumber();
	const names = useExerciseNames();
	return (
		<TapCard title={copy.recordsTitle}>
			{records.map((record, index) => {
				const name = names.get(record.exerciseId) ?? "";
				const set = `${number(record.weight)} ${record.unit} × ${record.reps}`;
				const date = new Date(record.date).toLocaleDateString(
					dateLocale(locale),
					{ day: "numeric", month: "short" },
				);
				// The newest record is the one value this card highlights.
				const highlighted = index === 0;
				return (
					<Pressable
						key={record.exerciseId}
						accessibilityRole="button"
						accessibilityLabel={`${fmt(copy.recordRow, { name, set, date })}${highlighted ? `, ${copy.record}` : ""}`}
						onPress={() =>
							router.push({
								pathname: "/exercise/[id]",
								params: { id: record.exerciseId },
							})
						}
						style={({ pressed }) => [
							styles.recordRow,
							index > 0 && styles.separated,
							pressed && styles.pressed,
						]}
					>
						<View style={styles.flex}>
							<AppText variant="label" style={styles.text}>
								{name}
							</AppText>
							<AppText variant="footnote">{date}</AppText>
						</View>
						<View style={styles.value}>
							<AppText
								variant="label"
								style={[styles.strong, highlighted && styles.accent]}
							>
								{set}
							</AppText>
							{highlighted ? (
								<AppText variant="caption">{copy.record}</AppText>
							) : null}
						</View>
					</Pressable>
				);
			})}
		</TapCard>
	);
}

function WeightCard({ weight }: { weight: Overview["bodyWeight"] }) {
	const styles = useThemedStyles(createStyles);
	const router = useRouter();
	const { t, locale } = useI18n();
	const copy = t.progress.overview;
	const number = useNumber();
	const { points, latest } = weight;
	if (latest === null)
		return (
			<TapCard title={copy.weightLatestTitle}>
				<EmptyState
					icon={{
						ios: "scalemass",
						android: "monitor_weight",
						web: "monitor_weight",
					}}
					title={copy.noWeight}
					body={copy.noWeightBody}
					action={{
						label: copy.weighIn,
						onPress: () => router.push("/progress/body"),
					}}
				/>
			</TapCard>
		);
	const kilos = points.map((point) => toKg(point.weight, point.unit));
	const first = kilos[0];
	const last = kilos[kilos.length - 1];
	const change =
		first === undefined || last === undefined || kilos.length < 2
			? null
			: Math.round((last - first) * 10) / 10;
	// The span the weigh-ins really cover, not the 6-week window (APP-2068).
	const spanOf = weightTrendSpan(
		points[0]?.date ?? 0,
		points[points.length - 1]?.date ?? 0,
		deviceUtcOffsetMinutes,
	);
	const sameDay = spanOf.unit === "days" && spanOf.count === 0;
	const span = plural(locale, spanOf.count, copy.weightSpan[spanOf.unit]);
	const title =
		kilos.length >= 2 && spanOf.unit === "weeks" && spanOf.count >= 6
			? copy.weightTitle
			: copy.weightLatestTitle;
	const delta =
		change === null
			? fmt(copy.weightSince, {
					date: new Date(latest.date).toLocaleDateString(dateLocale(locale), {
						day: "numeric",
						month: "short",
					}),
				})
			: change < 0
				? fmt(sameDay ? copy.weightDownSameDay : copy.weightDown, {
						n: number(-change),
						span,
					})
				: change > 0
					? fmt(sameDay ? copy.weightUpSameDay : copy.weightUp, {
							n: number(change),
							span,
						})
					: sameDay
						? copy.weightSameSameDay
						: fmt(copy.weightSame, { span });
	const summary =
		first !== undefined && last !== undefined && kilos.length >= 2
			? fmt(sameDay ? copy.weightSummarySameDay : copy.weightSummary, {
					span,
					from: number(first),
					to: number(last),
				})
			: undefined;
	return (
		<TapCard
			title={title}
			href="/progress/body"
			label={[
				title,
				`${number(latest.weight)} ${latest.unit}`,
				summary ?? delta,
			].join(". ")}
		>
			<View style={styles.weightValue}>
				<AppText variant="stat">{number(latest.weight)}</AppText>
				<AppText variant="label">{latest.unit}</AppText>
			</View>
			<AppText variant="footnote">{delta}</AppText>
			{kilos.length >= 2 ? <Sparkline values={kilos} height={48} /> : null}
		</TapCard>
	);
}

function LinkTiles() {
	const styles = useThemedStyles(createStyles);
	const router = useRouter();
	const colors = useTokens();
	const { t } = useI18n();
	const copy = t.progress.overview;
	const largeText = useLargeText();
	const [rowWidth, setRowWidth] = useState(0);
	const [needed, setNeeded] = useState<Record<string, number>>({});
	const tiles = [
		{ href: "/progress/body", label: copy.body, sport: null },
		{ href: "/progress/running", label: copy.running, sport: "running" },
		{ href: "/progress/cycling", label: copy.cycling, sport: "cycling" },
	] as const;
	const measured = tiles.map((tile) => needed[tile.href]);
	const large =
		largeText ||
		(rowWidth > 0 &&
			measured.every((width) => width !== undefined) &&
			!linkTilesFit(rowWidth, measured as number[]));
	return (
		<View
			testID="progress-links"
			style={large ? styles.linkList : styles.links}
			onLayout={(event) => setRowWidth(event.nativeEvent.layout.width)}
		>
			{largeText ? null : (
				<View
					style={styles.measure}
					pointerEvents="none"
					accessibilityElementsHidden
					importantForAccessibility="no-hide-descendants"
				>
					{tiles.map((tile) => (
						<View
							key={tile.href}
							testID={`progress-link-measure-${tile.sport ?? "body"}`}
							style={styles.measureLabel}
							onLayout={(event) => {
								const { width } = event.nativeEvent.layout;
								setNeeded((current) =>
									current[tile.href] === width
										? current
										: { ...current, [tile.href]: width },
								);
							}}
						>
							<AppText variant="label" numberOfLines={1}>
								{tile.label}
							</AppText>
							<Chevron />
						</View>
					))}
				</View>
			)}
			{tiles.map((tile, index) => (
				<Pressable
					key={tile.href}
					accessibilityRole="button"
					accessibilityLabel={tile.label}
					onPress={() => router.push(tile.href)}
					style={({ pressed }) => [
						large ? styles.linkRow : styles.linkTile,
						large && index > 0 && styles.separated,
						pressed && styles.pressed,
					]}
				>
					{tile.sport ? (
						<SportIcon sport={tile.sport} size={32} />
					) : (
						<View
							style={[styles.bodyIcon, { backgroundColor: colors.surface2 }]}
						>
							<AppText variant="label" style={styles.muted}>
								kg
							</AppText>
						</View>
					)}
					<View style={styles.linkLabel}>
						<AppText
							variant="label"
							style={[styles.text, styles.flex]}
							numberOfLines={large ? undefined : 1}
						>
							{tile.label}
						</AppText>
						<Chevron />
					</View>
				</Pressable>
			))}
		</View>
	);
}

/** The tile row's gap and each tile's side padding, as in the styles below. */
const LINK_GAP = spacing.sm;
const LINK_PADDING = 10;

/**
 * Whether each link label, with its chevron, fits a third of the row at its
 * natural size (APP-2278). When one does not, the links become the list, so a
 * label never shrinks below the chosen text size.
 */
export function linkTilesFit(rowWidth: number, labelWidths: number[]) {
	const tile =
		(rowWidth - LINK_GAP * (labelWidths.length - 1)) / labelWidths.length;
	return labelWidths.every((width) => width <= tile - 2 * LINK_PADDING);
}

/**
 * A shared minimum width for a column of views: the widest one measured, so
 * the bars beside them line up (APP-2278).
 */
function useWidestLayout() {
	const [width, setWidth] = useState<number>();
	const onLayout = useCallback((event: LayoutChangeEvent) => {
		const next = event.nativeEvent.layout.width;
		setWidth((current) =>
			current === undefined || next > current ? next : current,
		);
	}, []);
	return [width, onLayout] as const;
}

/** Exercise names by ID, shipped and personal. */
function useExerciseNames() {
	const exercises = useExercises();
	return useMemo(
		() => new Map((exercises ?? []).map((e) => [e._id as string, e.name])),
		[exercises],
	);
}

const createStyles = (colors: Tokens) =>
	StyleSheet.create({
		root: { flex: 1, backgroundColor: colors.bg },
		content: {
			padding: 20,
			paddingTop: 12,
			gap: 12,
			paddingBottom: spacing.lg,
		},
		card: {
			backgroundColor: colors.surface,
			borderRadius: radius.cardLg,
			borderCurve: "continuous",
			paddingHorizontal: spacing.md,
			paddingVertical: 14,
			gap: 10,
		},
		tapArea: { gap: 10 },
		pressed: { opacity: 0.6 },
		head: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
		overline: { flex: 1, color: colors.textMuted },
		chevron: { color: colors.textFaint },
		flex: { flex: 1, minWidth: 0 },
		text: { color: colors.text },
		strong: { color: colors.text, fontWeight: "700" },
		accent: { color: colors.accentInk },
		muted: { color: colors.textMuted },
		action: { color: colors.accentInk },
		value: { alignItems: "flex-end" },
		muscleRow: {
			flexDirection: "row",
			alignItems: "center",
			gap: 10,
			minHeight: 36,
		},
		muscleStack: { gap: 6, paddingVertical: 4 },
		muscleName: { width: 92 },
		muscleHead: {
			flexDirection: "row",
			justifyContent: "space-between",
			alignItems: "center",
			gap: spacing.sm,
		},
		track: {
			height: 10,
			borderRadius: 5,
			backgroundColor: colors.surface2,
		},
		fill: {
			position: "absolute",
			left: 0,
			top: 0,
			bottom: 0,
			borderRadius: 5,
			backgroundColor: colors.textMuted,
			opacity: 0.55,
		},
		average: {
			position: "absolute",
			top: -4,
			bottom: -4,
			width: 0,
			marginLeft: -1,
			borderLeftWidth: 2,
			borderStyle: "dotted",
			borderColor: colors.text,
		},
		liftRow: {
			flexDirection: "row",
			alignItems: "center",
			gap: 10,
			minHeight: 48,
			paddingVertical: 6,
		},
		liftStack: { gap: 4, paddingVertical: 8 },
		separated: {
			borderTopWidth: StyleSheet.hairlineWidth,
			borderTopColor: colors.separator,
		},
		recordRow: {
			flexDirection: "row",
			alignItems: "center",
			gap: 10,
			minHeight: 48,
			paddingVertical: 6,
		},
		footer: {
			minHeight: 44,
			justifyContent: "center",
			borderTopWidth: StyleSheet.hairlineWidth,
			borderTopColor: colors.separator,
		},
		weightValue: { flexDirection: "row", alignItems: "baseline", gap: 4 },
		links: { flexDirection: "row", gap: LINK_GAP },
		measure: { position: "absolute", top: 0, left: 0, opacity: 0 },
		measureLabel: {
			flexDirection: "row",
			alignItems: "center",
			alignSelf: "flex-start",
			gap: 2,
		},
		linkTile: {
			flex: 1,
			minHeight: 44,
			gap: spacing.sm,
			padding: 12,
			paddingHorizontal: LINK_PADDING,
			backgroundColor: colors.surface,
			borderRadius: radius.card,
			borderCurve: "continuous",
		},
		linkList: {
			backgroundColor: colors.surface,
			borderRadius: radius.card,
			borderCurve: "continuous",
			overflow: "hidden",
		},
		linkRow: {
			flexDirection: "row",
			alignItems: "center",
			gap: 12,
			minHeight: 52,
			paddingHorizontal: 12,
			paddingVertical: 10,
		},
		linkLabel: {
			flexDirection: "row",
			alignItems: "center",
			gap: 2,
			flexShrink: 1,
			flexGrow: 1,
		},
		bodyIcon: {
			width: 32,
			height: 32,
			borderRadius: 10,
			alignItems: "center",
			justifyContent: "center",
		},
	});
