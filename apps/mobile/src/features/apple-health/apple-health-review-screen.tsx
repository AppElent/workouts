import { formatDuration } from "@foundry/core";
import { router, Stack, usePreventRemove } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { useOnline } from "../../convex/online";
import { useAccountWrite } from "../../data/account-write";
import { formatSessionDate } from "../../data/session-data";
import { dateLocale, fmt, plural, useI18n } from "../../i18n";
import { spacing, useTokens } from "../../theme";
import { FormScreen, FormSection } from "../../ui/form";
import { SkeletonGroup, SkeletonList } from "../../ui/skeleton";
import { AppText } from "../../ui/text";
import { formatKilometers } from "../training/endurance/endurance-format";
import {
	type DuplicateReason,
	defaultSelection,
	type HealthKind,
	type HealthReview,
	type ImportItem,
	type ReviewWorkout,
	reviewImportItems,
} from "./apple-health-review";
import {
	enabledKinds,
	isAppleHealthOn,
	useAppleHealthState,
} from "./apple-health-state";
import {
	loadHealthReview,
	reviewStart,
	sendImport,
	useHealthImportServer,
} from "./apple-health-sync";
import { useAppleHealthSession } from "./use-apple-health-session";

/** Rows a workout section shows before "Show all". */
const COLLAPSED_ROWS = 5;
const ALL_KINDS: ReadonlySet<HealthKind> = new Set(["workouts", "weight"]);

type PartialImport = { saved: number; total: number; remaining: ImportItem[] };

/**
 * The review sheet (`designs/app/apple-health_final.md`, screens 3 and 6):
 * reads Health when it opens, lets the person uncheck what they don't want and
 * imports the rest in batches. Closing it saves nothing and leaves the import
 * off; it cannot close while a batch is on its way.
 */
export function AppleHealthReviewScreen() {
	const { t, locale } = useI18n();
	const c = t.appleHealth.review;
	const colors = useTokens();
	const online = useOnline();
	const server = useHealthImportServer();
	const { subject } = useAccountWrite();
	const [state, update] = useAppleHealthState(subject);
	const [review, session] = useAppleHealthSession();
	const kinds = isAppleHealthOn(state) ? enabledKinds(state) : ALL_KINDS;
	const [chosen, setChosen] = useState<Set<string> | null>(null);
	const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
	const [saving, setSaving] = useState(false);
	const [partial, setPartial] = useState<PartialImport | null>(null);
	const [done, setDone] = useState(false);

	function load() {
		const now = Date.now();
		const since = reviewStart(now);
		setChosen(null);
		void session.load(since, () =>
			loadHealthReview({ server, since, now, kinds }),
		);
	}

	// biome-ignore lint/correctness/useExhaustiveDependencies: reads Health once per opening.
	useEffect(() => {
		if (review.status === "idle") load();
	}, []);
	// Closing forgets the review (but keeps "Nothing found" for the screen).
	useEffect(() => () => session.close(), [session]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs once per read result.
	useEffect(() => {
		if (review.status !== "empty") return;
		// Everything Health holds was imported or skipped before (another
		// iPhone, or a reset of this one): nothing to review, so the import
		// turns on. A truly empty read keeps it off and shows "Nothing found".
		if (review.alreadySeen > 0) {
			update((current) => ({
				...current,
				workouts: current.workouts || kinds.has("workouts"),
				weight: current.weight || kinds.has("weight"),
				lastCheckAt: Date.now(),
			}));
			session.reset();
		}
		router.back();
	}, [review]);

	usePreventRemove(saving, () => {});
	// Leaves once the saving hold above has been released.
	useEffect(() => {
		if (done && !saving) router.back();
	}, [done, saving]);

	const ready = review.status === "ready" ? review.review : null;
	const selected = useMemo(
		() => chosen ?? (ready ? defaultSelection(ready) : new Set<string>()),
		[chosen, ready],
	);
	const records = ready ? countRecords(ready, selected) : 0;

	function toggle(keys: readonly string[], on: boolean) {
		const next = new Set(selected);
		for (const key of keys) {
			if (on) next.add(key);
			else next.delete(key);
		}
		setChosen(next);
	}

	async function finish(items: ImportItem[], before: PartialImport | null) {
		setSaving(true);
		try {
			const outcome = await sendImport(server, items);
			const saved = (before?.saved ?? 0) + outcome.saved;
			const total = before?.total ?? outcome.total;
			update((current) => ({
				...current,
				importedWorkouts: current.importedWorkouts + outcome.savedWorkouts,
				importedWeights: current.importedWeights + outcome.savedWeights,
			}));
			if (outcome.remaining.length > 0) {
				setPartial({ saved, total, remaining: outcome.remaining });
				return;
			}
			// Only a fully delivered review turns the import on: until then an
			// unchecked row's skip may not have reached the server.
			update((current) => ({
				...current,
				workouts: current.workouts || kinds.has("workouts"),
				weight: current.weight || kinds.has("weight"),
				lastCheckAt: Date.now(),
			}));
			session.reset();
			setDone(true);
		} finally {
			setSaving(false);
		}
	}

	const header = (
		<Stack.Screen
			options={{
				gestureEnabled: !saving,
				headerLeft: () => (
					<Pressable
						accessibilityRole="button"
						accessibilityLabel={c.close}
						accessibilityState={{ disabled: saving }}
						disabled={saving}
						onPress={() => router.back()}
						style={{
							minWidth: 44,
							minHeight: 44,
							alignItems: "center",
							justifyContent: "center",
						}}
					>
						<SymbolView name="xmark" size={18} tintColor={colors.text} />
					</Pressable>
				),
			}}
		/>
	);

	if (partial)
		return (
			<FormScreen
				avoidKeyboard={false}
				primaryAction={{
					label: saving ? c.importing : c.retry,
					disabled: saving || !online,
					onPress: () => void finish(partial.remaining, partial),
				}}
			>
				{header}
				<View
					accessibilityRole="alert"
					style={{
						padding: spacing.md,
						gap: spacing.xs,
						borderRadius: 12,
						borderCurve: "continuous",
						borderWidth: 1,
						borderColor: colors.warnBorder,
						backgroundColor: colors.warnSoft,
					}}
				>
					<AppText variant="heading">
						{fmt(c.partial, { saved: partial.saved, total: partial.total })}
					</AppText>
					<AppText>{c.partialBody}</AppText>
				</View>
				{online ? null : (
					<AppText variant="caption">{t.common.offline}</AppText>
				)}
			</FormScreen>
		);

	if (review.status === "error")
		return (
			<FormScreen
				avoidKeyboard={false}
				primaryAction={{ label: t.common.retry, onPress: load }}
			>
				{header}
				<AppText>{t.appleHealth.readError}</AppText>
			</FormScreen>
		);

	if (!ready || review.status !== "ready")
		return (
			<FormScreen
				avoidKeyboard={false}
				primaryAction={{
					label: plural(locale, 0, c.import),
					disabled: true,
					onPress: () => {},
				}}
			>
				{header}
				<SkeletonGroup label={c.loading}>
					<SkeletonList rows={4} leading={false} />
				</SkeletonGroup>
			</FormScreen>
		);

	const since = new Date(review.since).toLocaleDateString(dateLocale(locale), {
		day: "numeric",
		month: "long",
	});

	return (
		<FormScreen
			avoidKeyboard={false}
			primaryAction={{
				label: saving ? c.importing : plural(locale, records, c.import),
				disabled: saving || !online || records === 0,
				onPress: () => void finish(reviewImportItems(ready, selected), null),
			}}
		>
			{header}
			<AppText>{fmt(c.range, { from: since })}</AppText>
			{ready.weights.length > 0 ? (
				<WeightSection
					review={ready}
					selected={selected}
					disabled={saving}
					onToggle={toggle}
				/>
			) : null}
			{(["running", "cycling"] as const).map((sport) =>
				ready[sport].length > 0 ? (
					<WorkoutSection
						key={sport}
						sport={sport}
						rows={ready[sport]}
						selected={selected}
						expanded={expanded.has(sport)}
						disabled={saving}
						onExpand={() => setExpanded(new Set([...expanded, sport]))}
						onToggle={toggle}
					/>
				) : null,
			)}
			{ready.withoutDistance > 0 ? (
				<AppText variant="caption">
					{plural(locale, ready.withoutDistance, c.withoutDistance)}
				</AppText>
			) : null}
			{online ? null : <AppText variant="caption">{t.common.offline}</AppText>}
		</FormScreen>
	);
}

function countRecords(review: HealthReview, selected: ReadonlySet<string>) {
	let count = 0;
	for (const row of [...review.running, ...review.cycling, ...review.weights])
		if (selected.has(row.key)) count++;
	return count;
}

type ToggleProps = {
	selected: ReadonlySet<string>;
	disabled: boolean;
	onToggle: (keys: readonly string[], on: boolean) => void;
};

function SectionHeader({
	title,
	keys,
	selected,
	disabled,
	onToggle,
}: ToggleProps & { title: string; keys: readonly string[] }) {
	const { t } = useI18n();
	const c = t.appleHealth.review;
	const colors = useTokens();
	const all = keys.every((key) => selected.has(key));
	return (
		<View
			style={{
				flexDirection: "row",
				alignItems: "center",
				justifyContent: "space-between",
				gap: spacing.sm,
			}}
		>
			<AppText variant="label" style={{ flex: 1 }}>
				{title}
			</AppText>
			<Pressable
				accessibilityRole="button"
				accessibilityLabel={`${all ? c.none : c.all}, ${title}`}
				disabled={disabled}
				onPress={() => onToggle(keys, !all)}
				hitSlop={12}
			>
				<AppText variant="label" style={{ color: colors.accent }}>
					{all ? c.none : c.all}
				</AppText>
			</Pressable>
		</View>
	);
}

function WeightSection({
	review,
	...toggle
}: ToggleProps & { review: HealthReview }) {
	const { t, locale } = useI18n();
	const c = t.appleHealth.review;
	const keys = review.weights.map((day) => day.key);
	const first = review.weights[0];
	const last = review.weights[review.weights.length - 1];
	const kg = (value: number) =>
		value.toLocaleString(dateLocale(locale), {
			minimumFractionDigits: 1,
			maximumFractionDigits: 1,
		});
	const label = `${plural(locale, review.weights.length, c.days)} · ${fmt(
		c.weightRange,
		{ first: kg(first?.weightKg ?? 0), last: kg(last?.weightKg ?? 0) },
	)}`;
	const checked = keys.every((key) => toggle.selected.has(key));
	return (
		<View style={{ gap: spacing.xs }}>
			<SectionHeader title={c.weight} keys={keys} {...toggle} />
			<FormSection>
				<CheckRow
					title={label}
					checked={checked}
					disabled={toggle.disabled}
					onPress={() => toggle.onToggle(keys, !checked)}
				/>
			</FormSection>
		</View>
	);
}

function WorkoutSection({
	sport,
	rows,
	expanded,
	onExpand,
	...toggle
}: ToggleProps & {
	sport: "running" | "cycling";
	rows: ReviewWorkout[];
	expanded: boolean;
	onExpand: () => void;
}) {
	const { t, locale } = useI18n();
	const c = t.appleHealth.review;
	const colors = useTokens();
	const keys = rows.map((row) => row.key);
	const checked = keys.filter((key) => toggle.selected.has(key)).length;
	const shown = expanded ? rows : rows.slice(0, COLLAPSED_ROWS);
	return (
		<View style={{ gap: spacing.xs }}>
			<SectionHeader
				title={fmt(c[sport], { checked, total: rows.length })}
				keys={keys}
				{...toggle}
			/>
			<FormSection>
				{shown.map((row) => {
					const on = toggle.selected.has(row.key);
					return (
						<CheckRow
							key={row.key}
							title={`${formatSessionDate(row.start, locale)} · ${formatKilometers(row.distanceMeters, locale)} km`}
							detail={
								row.duplicate
									? reasonText(row.duplicate, sport, c)
									: `${formatDuration(row.durationSeconds, t.common.duration)} · ${row.sourceName}`
							}
							checked={on}
							disabled={toggle.disabled}
							onPress={() => toggle.onToggle([row.key], !on)}
						/>
					);
				})}
				{shown.length < rows.length ? (
					<Pressable
						accessibilityRole="button"
						onPress={onExpand}
						style={{
							minHeight: 44,
							justifyContent: "center",
							padding: spacing.md,
						}}
					>
						<AppText style={{ color: colors.accent }}>
							{fmt(c.showAll, { count: rows.length })}
						</AppText>
					</Pressable>
				) : null}
			</FormSection>
		</View>
	);
}

function reasonText(
	reason: DuplicateReason,
	sport: "running" | "cycling",
	c: ReturnType<typeof useI18n>["t"]["appleHealth"]["review"],
) {
	const run = sport === "running";
	switch (reason.kind) {
		case "own":
			return run ? c.ownRun : c.ownRide;
		case "watch":
			return fmt(run ? c.watchRun : c.watchRide, { source: reason.source });
		case "health":
			return fmt(run ? c.healthRun : c.healthRide, { source: reason.source });
	}
}

function CheckRow({
	title,
	detail,
	checked,
	disabled,
	onPress,
}: {
	title: string;
	detail?: string;
	checked: boolean;
	disabled: boolean;
	onPress: () => void;
}) {
	const colors = useTokens();
	return (
		<Pressable
			accessibilityRole="checkbox"
			accessibilityLabel={detail ? `${title}, ${detail}` : title}
			accessibilityState={{ checked, disabled }}
			disabled={disabled}
			onPress={onPress}
			style={{
				minHeight: 56,
				flexDirection: "row",
				alignItems: "center",
				gap: spacing.md,
				paddingHorizontal: spacing.md,
				paddingVertical: spacing.sm,
			}}
		>
			<SymbolView
				name={
					checked
						? {
								ios: "checkmark.circle.fill",
								android: "check_circle",
								web: "check_circle",
							}
						: {
								ios: "circle",
								android: "radio_button_unchecked",
								web: "radio_button_unchecked",
							}
				}
				size={24}
				tintColor={checked ? colors.accent : colors.textFaint}
			/>
			<View style={{ flex: 1, gap: 2 }}>
				<AppText>{title}</AppText>
				{detail ? <AppText variant="caption">{detail}</AppText> : null}
			</View>
		</Pressable>
	);
}
