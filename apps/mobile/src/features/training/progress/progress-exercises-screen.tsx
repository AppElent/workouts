import { fmt, toKg } from "@foundry/core";
import { Stack, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { api } from "../../../convex/api";
import { useQuery } from "../../../convex/query-cache";
import { useExercises } from "../../../data/exercises";
import { dateLocale, localizeDecimal, useI18n } from "../../../i18n";
import { radius, spacing, type Tokens, useThemedStyles } from "../../../theme";
import { EmptyState } from "../../../ui/empty-state";
import { FormSearchField } from "../../../ui/form";
import { SkeletonList } from "../../../ui/skeleton";
import { AppText } from "../../../ui/text";

/**
 * The exercise picker as a searchable list (APP-1222): without a query the
 * exercises with a One-rep Max, newest first; with one, every exercise whose
 * name matches. A row opens the exercise's own progress.
 */
export function ProgressExercisesScreen() {
	const styles = useThemedStyles(createStyles);
	const router = useRouter();
	const { t, locale } = useI18n();
	const copy = t.progress.exerciseList;
	const exercises = useExercises();
	const current = useQuery(api.oneRepMaxes.listCurrentForUser, {});
	const [search, setSearch] = useState("");
	const query = search.trim().toLocaleLowerCase();

	const rows = useMemo(() => {
		if (!exercises || !current) return undefined;
		const maxes = new Map(current.map((orm) => [orm.exerciseId, orm]));
		if (query)
			return exercises
				.filter((e) => e.name.toLocaleLowerCase().includes(query))
				.map((exercise) => ({ exercise, orm: maxes.get(exercise._id) }));
		return exercises
			.flatMap((exercise) => {
				const orm = maxes.get(exercise._id);
				return orm ? [{ exercise, orm }] : [];
			})
			.sort((a, b) => (b.orm?.date ?? 0) - (a.orm?.date ?? 0));
	}, [exercises, current, query]);

	return (
		<>
			<Stack.Screen options={{ title: copy.title, headerLargeTitle: false }} />
			<FlatList
				contentInsetAdjustmentBehavior="automatic"
				keyboardDismissMode="on-drag"
				keyboardShouldPersistTaps="handled"
				style={styles.root}
				contentContainerStyle={styles.content}
				data={rows ?? []}
				keyExtractor={(row) => row.exercise._id}
				ListHeaderComponent={
					<View style={styles.header}>
						<FormSearchField
							label={copy.search}
							placeholder={copy.search}
							value={search}
							onChangeText={setSearch}
							autoCorrect={false}
							returnKeyType="search"
						/>
						{rows && rows.length > 0 ? (
							<AppText variant="eyebrow" style={styles.eyebrow}>
								{query ? copy.results : copy.trained}
							</AppText>
						) : null}
					</View>
				}
				ListEmptyComponent={
					rows === undefined ? (
						<SkeletonList rows={5} />
					) : (
						<EmptyState
							appearance={query ? "search" : "default"}
							body={
								query
									? fmt(copy.noResults, { query: search.trim() })
									: copy.noTrained
							}
						/>
					)
				}
				renderItem={({ item, index }) => {
					const { exercise, orm } = item;
					const detail = orm
						? fmt(copy.oneRepMax, {
								value: localizeDecimal(
									String(Math.round(toKg(orm.value, orm.unit) * 10) / 10),
									locale,
								),
								date: new Date(orm.date).toLocaleDateString(
									dateLocale(locale),
									{ day: "numeric", month: "short" },
								),
							})
						: null;
					const last = index === (rows?.length ?? 0) - 1;
					return (
						<Pressable
							accessibilityRole="button"
							accessibilityLabel={
								detail ? `${exercise.name}, ${detail}` : exercise.name
							}
							onPress={() =>
								router.push({
									pathname: "/exercise/[id]",
									params: { id: exercise._id },
								})
							}
							style={({ pressed }) => [
								styles.row,
								index === 0 && styles.first,
								last && styles.last,
								index > 0 && styles.separated,
								pressed && styles.pressed,
							]}
						>
							<View style={styles.flex}>
								<AppText variant="row">{exercise.name}</AppText>
								{detail ? <AppText variant="footnote">{detail}</AppText> : null}
							</View>
							<AppText variant="secondary" style={styles.chevron}>
								›
							</AppText>
						</Pressable>
					);
				}}
			/>
		</>
	);
}

const createStyles = (colors: Tokens) =>
	StyleSheet.create({
		root: { flex: 1, backgroundColor: colors.bg },
		content: { padding: 20, paddingTop: 12, paddingBottom: spacing.lg },
		header: { gap: spacing.md, marginBottom: spacing.sm },
		eyebrow: { color: colors.textMuted },
		row: {
			flexDirection: "row",
			alignItems: "center",
			gap: spacing.sm,
			minHeight: 56,
			paddingHorizontal: spacing.md,
			paddingVertical: 10,
			backgroundColor: colors.surface,
		},
		first: {
			borderTopLeftRadius: radius.card,
			borderTopRightRadius: radius.card,
		},
		last: {
			borderBottomLeftRadius: radius.card,
			borderBottomRightRadius: radius.card,
		},
		separated: {
			borderTopWidth: StyleSheet.hairlineWidth,
			borderTopColor: colors.separator,
		},
		pressed: { opacity: 0.6 },
		flex: { flex: 1, minWidth: 0 },
		chevron: { color: colors.textFaint },
	});
