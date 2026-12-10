/**
 * What a region says when it holds nothing yet — the React Native drawing.
 * `empty-state.tsx` re-exports it; `empty-state.ios.tsx` uses it for the
 * inline appearance and the system `ContentUnavailableView` for "search".
 *
 * An empty list is not a blank rectangle: it is a place where something can be
 * put, and the fastest way to explain that is to say so and offer the action.
 * The `action` is optional because some empty regions genuinely have no next
 * step of their own — a meal slot's plus control sits in its header, so the
 * slot only needs the sentence.
 */
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { spacing, useTokens } from "../theme";
import { GhostButton, PrimaryButton } from "./button";
import { AppText } from "./text";

export interface EmptyStateProps {
	title?: string;
	/** One sentence saying what goes here. Never just "No data". */
	body: string;
	/** Omit when the region's add control lives in its header. */
	action?: {
		label: string;
		onPress: () => void;
		/** The region's one main action, as a filled button. */
		prominent?: boolean;
	};
	/** "search" centres the state in a tall region with a magnifier. */
	appearance?: "default" | "search";
	/** A symbol in a round tile above the title, for a card-sized state. */
	icon?: SymbolViewProps["name"];
	/** What the state shows between its sentence and its action. */
	children?: ReactNode;
}

export function EmptyState({
	title,
	body,
	action,
	appearance = "default",
	icon,
	children,
}: EmptyStateProps) {
	const colors = useTokens();
	const search = appearance === "search";
	// A card-sized state (with an icon or content of its own) spaces its parts
	// further apart and keeps the title close to its sentence.
	const card = icon !== undefined || children !== undefined;
	const text = (
		<>
			{title ? (
				<AppText variant="heading" accessibilityRole="header">
					{title}
				</AppText>
			) : null}
			<AppText variant="caption" style={search ? styles.searchBody : undefined}>
				{body}
			</AppText>
		</>
	);
	return (
		<View style={[styles.root, card && styles.card, search && styles.search]}>
			{search ? (
				<SymbolView
					name={{ ios: "magnifyingglass", android: "search", web: "search" }}
					size={58}
					tintColor={colors.textFaint}
				/>
			) : null}
			{icon ? (
				<View style={[styles.iconTile, { backgroundColor: colors.surface2 }]}>
					<SymbolView name={icon} size={20} tintColor={colors.textMuted} />
				</View>
			) : null}
			{card ? <View style={styles.text}>{text}</View> : text}
			{children}
			{action?.prominent ? (
				<PrimaryButton label={action.label} onPress={action.onPress} />
			) : action ? (
				<GhostButton
					label={action.label}
					onPress={action.onPress}
					style={card ? styles.cardAction : styles.action}
				/>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	root: { gap: spacing.sm },
	card: { gap: spacing.md },
	text: { gap: spacing.xs },
	iconTile: {
		width: 44,
		height: 44,
		borderRadius: 22,
		alignItems: "center",
		justifyContent: "center",
	},
	search: {
		minHeight: 320,
		alignItems: "center",
		justifyContent: "center",
		gap: spacing.md,
		paddingHorizontal: spacing.xl,
		paddingVertical: spacing.xxl,
	},
	searchBody: { maxWidth: 320, textAlign: "center" },
	action: { alignSelf: "flex-start", marginTop: spacing.xs },
	cardAction: { alignSelf: "flex-start" },
});
