import { type EnduranceSport, parseWeeklyGoalKilometers } from "@foundry/core";
import { useMutation } from "convex/react";
import { Stack, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Button, ScrollView, TextInput, View } from "react-native";
import { api } from "../../../convex/api";
import { useOnline } from "../../../convex/online";
import { useQuery } from "../../../convex/query-cache";
import { fmt, useI18n } from "../../../i18n";
import { metrics, radius, spacing, type, useTokens } from "../../../theme";
import { TextAction } from "../../../ui/form";
import { ScreenHeader } from "../../../ui/screen-header";
import { SkeletonBlock, SkeletonGroup } from "../../../ui/skeleton";
import { AppText } from "../../../ui/text";
import { useScreenWrite } from "../../../ui/use-screen-write";
import { formatKilometers } from "./endurance-format";

/** Typed decimals are rounded down on entry; only digits stay. */
export function goalInputText(text: string) {
	return text.split(/[.,]/)[0].replace(/\D/g, "").slice(0, 4);
}

/** One weekly distance goal per sport, whole kilometres 1–1000 (APP-1816). */
export function EnduranceGoalScreen({
	sport,
	averageMeters,
}: {
	sport: EnduranceSport;
	/** The last four weeks' average, shown as a hint. */
	averageMeters?: number;
}) {
	const { locale, t } = useI18n();
	const copy = t.enduranceProgress;
	const colors = useTokens();
	const router = useRouter();
	const online = useOnline();
	const goals = useQuery(api.enduranceGoals.list, {});
	const current = goals?.[sport] ?? null;
	const setGoal = useMutation(api.enduranceGoals.set);
	const removeGoal = useMutation(api.enduranceGoals.remove);
	const write = useScreenWrite();
	const [text, setText] = useState("");
	const seeded = useRef(false);
	useEffect(() => {
		if (seeded.current || goals === undefined) return;
		seeded.current = true;
		if (current !== null) setText(String(current / 1000));
	}, [goals, current]);
	const kilometers = parseWeeklyGoalKilometers(text);
	const canSave = kilometers !== null && online && !write.busy;

	async function save() {
		if (kilometers === null || !canSave) return;
		const done = await write.run(copy.saveError, async () => {
			await setGoal({ sport, weeklyDistanceMeters: kilometers * 1000 });
			return true;
		});
		if (done) router.back();
	}

	async function remove() {
		if (!online || write.busy) return;
		const done = await write.run(copy.saveError, async () => {
			await removeGoal({ sport });
			return true;
		});
		if (done) router.back();
	}

	return (
		<>
			<ScreenHeader
				title={copy.goalTitle}
				action={{
					label: copy.save,
					onPress: () => void save(),
					disabled: !canSave,
				}}
			/>
			<Stack.Screen
				options={{
					headerLeft: () => (
						<Button
							title={copy.cancel}
							onPress={() => router.back()}
							color={colors.accent}
						/>
					),
				}}
			/>
			<ScrollView
				style={{ flex: 1, backgroundColor: colors.bg }}
				contentInsetAdjustmentBehavior="automatic"
				keyboardShouldPersistTaps="handled"
				contentContainerStyle={{
					alignSelf: "center",
					width: "100%",
					maxWidth: metrics.formMaxWidth,
					padding: metrics.screenGutter,
					gap: spacing.md,
				}}
			>
				<AppText variant="body">
					{sport === "running"
						? copy.goalQuestionRunning
						: copy.goalQuestionCycling}
				</AppText>
				{goals === undefined ? (
					<SkeletonGroup label={copy.goalTitle}>
						<SkeletonBlock height={96} />
					</SkeletonGroup>
				) : (
					<View
						style={{
							flexDirection: "row",
							alignItems: "baseline",
							justifyContent: "center",
							gap: spacing.sm,
							paddingVertical: spacing.md,
							borderRadius: radius.cardLg,
							backgroundColor: colors.surface2,
						}}
					>
						<TextInput
							testID="endurance-goal-input"
							accessibilityLabel={copy.goalInput}
							accessibilityHint={copy.goalRange}
							value={text}
							onChangeText={(value) => setText(goalInputText(value))}
							keyboardType="number-pad"
							returnKeyType="done"
							onSubmitEditing={() => void save()}
							autoFocus
							placeholder="25"
							placeholderTextColor={colors.textFaint}
							style={{
								...type.quantity,
								color: colors.text,
								minWidth: 64,
								textAlign: "center",
							}}
						/>
						<AppText
							style={{
								...type.heading,
								color: colors.textMuted,
							}}
						>
							km
						</AppText>
					</View>
				)}
				{kilometers === null && text !== "" ? (
					<AppText variant="caption" style={{ color: colors.danger }}>
						{copy.goalRange}
					</AppText>
				) : (
					<AppText variant="caption">{copy.goalRange}</AppText>
				)}
				{averageMeters !== undefined && averageMeters > 0 ? (
					<AppText variant="caption">
						{fmt(
							sport === "running"
								? copy.goalAverageRunning
								: copy.goalAverageCycling,
							{ n: formatKilometers(averageMeters, locale) },
						)}
					</AppText>
				) : null}
				{!online ? <AppText variant="caption">{copy.offline}</AppText> : null}
				{current !== null ? (
					<TextAction
						label={copy.removeGoal}
						tone="destructive"
						onPress={() => void remove()}
						disabled={!online || write.busy}
					/>
				) : null}
			</ScrollView>
		</>
	);
}
