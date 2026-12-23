import { Stack } from "expo-router";
import { ScrollView, StyleSheet } from "react-native";
import { useI18n } from "../../../i18n";
import { type Tokens, useThemedStyles } from "../../../theme";
import { EnduranceProgress } from "../endurance/endurance-progress";
import { BodyMetricsPanel } from "./body-metrics-panel";

/** Body, Running or Cycling, opened from the Progress overview's link tiles. */
export function ProgressViewScreen({
	view,
}: {
	view: "body" | "running" | "cycling";
}) {
	const styles = useThemedStyles(createStyles);
	const { t } = useI18n();
	const copy = t.progress.overview;
	return (
		<>
			<Stack.Screen options={{ title: copy[view], headerLargeTitle: false }} />
			<ScrollView
				contentInsetAdjustmentBehavior="automatic"
				automaticallyAdjustKeyboardInsets
				keyboardDismissMode="interactive"
				style={styles.root}
				contentContainerStyle={styles.content}
				showsVerticalScrollIndicator={false}
			>
				{view === "body" ? (
					<BodyMetricsPanel />
				) : (
					<EnduranceProgress sport={view} />
				)}
			</ScrollView>
		</>
	);
}

const createStyles = (colors: Tokens) =>
	StyleSheet.create({
		root: { flex: 1, backgroundColor: colors.bg },
		content: { padding: 20, paddingTop: 12, gap: 14, paddingBottom: 24 },
	});
