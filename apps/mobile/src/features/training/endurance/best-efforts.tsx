import type { BestEffortKind } from "@foundry/core";
import { SymbolView } from "expo-symbols";
import { useMemo } from "react";
import { View } from "react-native";
import { api } from "../../../convex/api";
import { useQuery } from "../../../convex/query-cache";
import { useI18n } from "../../../i18n";
import { spacing, type, useTokens } from "../../../theme";
import { AppText } from "../../../ui/text";

/**
 * The account's best efforts, computed by the server on every read (ADR 0019),
 * so an edit or delete moves the badge at once. Undefined while loading.
 */
export function useBestEfforts() {
	return useQuery(api.enduranceActivities.bestEfforts, {});
}

/** Best-effort kinds per activity id, for badges in history and details. */
export function useBestEffortBadges(): ReadonlyMap<string, BestEffortKind[]> {
	const efforts = useBestEfforts();
	return useMemo(() => {
		const byId = new Map<string, BestEffortKind[]>();
		for (const effort of efforts ?? [])
			byId.set(effort.id, [...(byId.get(effort.id) ?? []), effort.kind]);
		return byId;
	}, [efforts]);
}

export function useBestEffortLabels() {
	const copy = useI18n().t.enduranceProgress;
	return {
		title: {
			fastest5k: copy.fastest5k,
			fastest10k: copy.fastest10k,
			longestRide: copy.longestRide,
		},
		badge: {
			fastest5k: copy.badge5k,
			fastest10k: copy.badge10k,
			longestRide: copy.badgeRide,
		},
	} satisfies Record<string, Record<BestEffortKind, string>>;
}

export function BestEffortBadges({
	kinds,
}: {
	kinds: readonly BestEffortKind[] | undefined;
}) {
	const labels = useBestEffortLabels();
	if (!kinds?.length) return null;
	return (
		<View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.xs }}>
			{kinds.map((kind) => (
				<RecordBadge
					key={kind}
					testID={`best-effort-${kind}`}
					label={labels.badge[kind]}
				/>
			))}
		</View>
	);
}

/** The trophy pill a record wears: one of the accent's few data uses (APP-1219). */
export function RecordBadge({
	label,
	testID,
}: {
	label: string;
	testID?: string;
}) {
	const colors = useTokens();
	return (
		<View
			testID={testID}
			style={{
				flexDirection: "row",
				alignItems: "center",
				gap: spacing.xs,
				paddingVertical: spacing.xs,
				paddingHorizontal: spacing.sm + 2,
				borderRadius: 9999,
				backgroundColor: colors.accentDim,
				alignSelf: "flex-start",
			}}
		>
			<SymbolView
				name="trophy"
				size={12}
				weight="semibold"
				tintColor={colors.accentInk}
				fallback={null}
			/>
			<AppText
				style={{
					...type.caption,
					fontWeight: "700",
					color: colors.accentInk,
					flexShrink: 1,
				}}
			>
				{label}
			</AppText>
		</View>
	);
}
