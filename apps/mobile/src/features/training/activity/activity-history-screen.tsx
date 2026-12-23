import { ACTIVITY_SPORTS, type ActivitySport } from "@foundry/core";
import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { useI18n } from "../../../i18n";
import { useTokens } from "../../../theme";
import { GhostButton } from "../../../ui/button";
import { EmptyState } from "../../../ui/empty-state";
import { Segmented } from "../../../ui/segmented";
import { SkeletonGroup, SkeletonList } from "../../../ui/skeleton";
import { ActivityRow } from "./activity-row";
import { useActivityPages } from "./use-activity-pages";

export function ActivityHistoryScreen() {
	const params = useLocalSearchParams<{ sport?: string }>();
	const [sport, setSport] = useState<ActivitySport | "all">(
		() => ACTIVITY_SPORTS.find((sport) => sport === params.sport) ?? "all",
	);
	const { t } = useI18n();
	const copy = t.activity;
	const colors = useTokens();
	const { items, loading, hasMore, loadMore } = useActivityPages(
		sport === "all" ? { work: true } : { sport, work: true },
	);
	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			style={{ flex: 1, backgroundColor: colors.bg }}
			contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 40 }}
		>
			<Stack.Screen options={{ title: copy.history }} />
			<Segmented
				value={sport}
				onChange={setSport}
				options={(["all", "strength", "running", "cycling"] as const).map(
					(value) => ({ value, label: copy[value] }),
				)}
			/>
			<View style={{ gap: 8 }}>
				{items.map((item) => (
					<ActivityRow key={`${item.sport}:${item.id}`} item={item} />
				))}
			</View>
			{loading ? (
				<SkeletonGroup label={copy.loading}>
					<SkeletonList />
				</SkeletonGroup>
			) : items.length === 0 ? (
				<EmptyState
					title={copy.emptyTitle}
					body={sport === "all" ? copy.emptyBody : copy.filteredEmpty}
				/>
			) : null}
			{hasMore && !loading ? (
				<GhostButton label={copy.loadMore} onPress={loadMore} />
			) : null}
		</ScrollView>
	);
}
