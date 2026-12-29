import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { appleHealthAvailable } from "../../../data/apple-health";
import { useI18n } from "../../../i18n";
import { radius, spacing, useTokens } from "../../../theme";
import {
	DisclosureRow,
	FormScreen,
	FormSection,
	TextAction,
} from "../../../ui/form";
import { Segmented } from "../../../ui/segmented";
import { AppText } from "../../../ui/text";
import {
	RATE_KEYS,
	type RateKey,
	rateKey,
} from "../../nutrition/check-in/check-in-format";
import { useCheckIn } from "../../nutrition/check-in/use-check-in";
import { useGoalRateChoice } from "../../nutrition/check-in/use-goal-rate-choice";

/**
 * The first-run sheet for an empty account (`use-first-run-prompt.ts`). It
 * leads to the existing goal editor, which returns to the diary on save; a
 * workout instead opens Train. Skip, or a swipe down, leaves the app as it
 * is: goals stay reachable from Profile.
 *
 * Optional steps (APP-1225) sit below, each skippable and each still in
 * Profile afterwards: the goal per week for the first check-in (APP-2238)
 * and the Apple Health import where the phone has it. A starting rotation
 * (APP-1224) joins once it exists.
 */
export function FirstRunScreen() {
	const { t } = useI18n();
	const copy = t.firstRun;
	const router = useRouter();
	const [healthAvailable] = useState(appleHealthAvailable);
	const close = () =>
		router.canGoBack() ? router.back() : router.replace("/");

	return (
		<>
			<Stack.Screen
				options={{
					title: "",
					headerRight: () => (
						<TextAction label={copy.skip} tone="neutral" onPress={close} />
					),
				}}
			/>
			<FormScreen
				nativeSheet
				primaryAction={{
					label: copy.setGoals,
					onPress: () =>
						router.push({
							pathname: "/nutrition-goals",
							params: { returnTo: "diary" },
						}),
				}}
			>
				<View testID="first-run-screen" style={{ gap: spacing.sm }}>
					<AppText variant="title" accessibilityRole="header">
						{copy.title}
					</AppText>
					<AppText variant="secondary">{copy.body}</AppText>
				</View>
				<FormSection title={copy.steps}>
					<Step number={1} title={copy.goalsStep} hint={copy.goalsHint} />
					<Step number={2} title={copy.logStep} hint={copy.logHint} />
				</FormSection>
				<GoalRateStep />
				{healthAvailable ? (
					<FormSection title={copy.optional} footer={copy.healthLater}>
						<DisclosureRow
							label={copy.healthStep}
							icon={{
								name: {
									ios: "heart.fill",
									android: "favorite",
									web: "favorite",
								},
								tile: "pink",
							}}
							onPress={() => router.push("/apple-health")}
						/>
					</FormSection>
				) : null}
				<FormSection footer={copy.later}>
					<DisclosureRow
						label={copy.workoutInstead}
						onPress={() => router.dismissTo("/train")}
					/>
				</FormSection>
			</FormScreen>
		</>
	);
}

function Step({
	number,
	title,
	hint,
}: {
	number: number;
	title: string;
	hint: string;
}) {
	const colors = useTokens();
	return (
		<View
			accessible
			accessibilityLabel={`${number}. ${title}. ${hint}`}
			style={{
				flexDirection: "row",
				alignItems: "flex-start",
				gap: spacing.md,
				paddingHorizontal: spacing.md,
				paddingVertical: 12,
			}}
		>
			<View
				style={{
					minWidth: 28,
					paddingHorizontal: 6,
					paddingVertical: 2,
					borderRadius: radius.pill,
					backgroundColor: colors.accentFill,
					alignItems: "center",
				}}
			>
				<AppText variant="label" style={{ color: colors.onAccent }}>
					{String(number)}
				</AppText>
			</View>
			<View style={{ flex: 1, gap: 2 }}>
				<AppText variant="body">{title}</AppText>
				<AppText variant="footnote" style={{ color: colors.textMuted }}>
					{hint}
				</AppText>
			</View>
		</View>
	);
}

/**
 * The pace the first weekly check-in proposes for. Untouched, nothing is
 * saved and the account keeps the pace it has: Maintain, unless one was
 * chosen before (on this or another installation).
 */
function GoalRateStep() {
	const { t } = useI18n();
	const copy = t.checkIn;
	const { chosen, choose } = useGoalRateChoice();
	const { checkIn } = useCheckIn();
	const saved: RateKey = checkIn ? rateKey(checkIn.goalRate) : "maintain";
	return (
		<View testID="first-run-goal-rate" style={{ gap: spacing.sm }}>
			<AppText variant="label">{copy.goalRate}</AppText>
			<Segmented
				maxSegments={4}
				value={chosen ?? saved}
				options={RATE_KEYS.map((key) => ({
					value: key,
					label: copy.rates[key],
					accessibilityLabel: copy.ratesSpoken[key],
				}))}
				onChange={(key) => void choose(key)}
			/>
			<AppText variant="caption">{t.firstRun.rateLater}</AppText>
		</View>
	);
}
