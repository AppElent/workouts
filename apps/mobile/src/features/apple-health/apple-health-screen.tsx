import { router } from "expo-router";
import { useState } from "react";
import { Switch, View } from "react-native";
import { useAccountWrite } from "../../data/account-write";
import { requestAppleHealthRead } from "../../data/apple-health";
import { dateLocale, fmt, type Locale, plural, useI18n } from "../../i18n";
import { spacing, useTokens } from "../../theme";
import { FormScreen, FormSection, TextAction } from "../../ui/form";
import { AppText } from "../../ui/text";
import { useToast } from "../../ui/toast";
import { isAppleHealthOn, useAppleHealthState } from "./apple-health-state";
import { useAppleHealthSession } from "./use-apple-health-session";

/**
 * Profile › Apple Health (`designs/app/apple-health_final.md`, screens 2, 4
 * and 5): the explanation while off, "Nothing found" after an empty review,
 * and the switches and last check while on.
 */
export function AppleHealthScreen() {
	const { t, locale } = useI18n();
	const c = t.appleHealth;
	const { subject } = useAccountWrite();
	const [state, update] = useAppleHealthState(subject);
	const [review, session] = useAppleHealthSession();
	const toast = useToast();
	const [asking, setAsking] = useState(false);
	const on = isAppleHealthOn(state);

	async function openReview() {
		if (asking) return;
		setAsking(true);
		try {
			// iOS asks once; after that this resolves at once whatever was chosen.
			await requestAppleHealthRead();
			session.reset();
			router.push("/apple-health-review");
		} catch {
			toast.error(c.readError);
		} finally {
			setAsking(false);
		}
	}

	if (on)
		return (
			<FormScreen avoidKeyboard={false}>
				<FormSection
					footer={
						state.lastCheckAt === undefined
							? c.notCheckedYet
							: fmt(c.lastCheck, {
									when: lastCheckLabel(state.lastCheckAt, locale, c.today),
								})
					}
				>
					<SwitchRow
						label={c.workouts}
						detail={plural(locale, state.importedWorkouts, c.imported)}
						value={state.workouts}
						onChange={(workouts) =>
							update((current) => ({ ...current, workouts }))
						}
					/>
					<SwitchRow
						label={c.weight}
						detail={plural(locale, state.importedWeights, c.imported)}
						value={state.weight}
						onChange={(weight) => update((current) => ({ ...current, weight }))}
					/>
				</FormSection>
				<FormSection footer={c.deletedStays}>
					<TextAction
						label={c.checkNow}
						disabled={asking}
						onPress={() => void openReview()}
					/>
				</FormSection>
			</FormScreen>
		);

	if (review.status === "empty")
		return (
			<FormScreen
				avoidKeyboard={false}
				primaryAction={{
					label: c.checkAgain,
					loading: asking,
					onPress: () => void openReview(),
				}}
			>
				<FormSection>
					<View style={{ padding: spacing.md, gap: spacing.xs }}>
						<AppText variant="heading" accessibilityRole="header">
							{c.nothingTitle}
						</AppText>
						<AppText>{c.nothingBody}</AppText>
						<AppText variant="caption">{c.nothingPermission}</AppText>
					</View>
				</FormSection>
				<AppText variant="caption">{c.manualStill}</AppText>
			</FormScreen>
		);

	return (
		<FormScreen
			avoidKeyboard={false}
			primaryAction={{
				label: c.continue,
				loading: asking,
				onPress: () => void openReview(),
			}}
		>
			<AppText>{c.intro}</AppText>
			<FormSection title={c.reads}>
				<ReadRow label={c.workouts} detail={c.workoutsDetail} />
				<ReadRow label={c.weight} detail={c.weightDetail} />
			</FormSection>
			<AppText variant="caption">{c.dataNote}</AppText>
		</FormScreen>
	);
}

/** "today 09:40", or the date and time when it was another day. */
function lastCheckLabel(at: number, locale: Locale, today: string) {
	const date = new Date(at);
	const time = date.toLocaleTimeString(dateLocale(locale), {
		hour: "2-digit",
		minute: "2-digit",
	});
	if (date.toDateString() === new Date().toDateString())
		return `${today} ${time}`;
	return `${date.toLocaleDateString(dateLocale(locale), {
		day: "numeric",
		month: "short",
	})} ${time}`;
}

function ReadRow({ label, detail }: { label: string; detail: string }) {
	return (
		<View
			accessible
			style={{ minHeight: 48, padding: spacing.md, gap: 2 }}
			accessibilityLabel={`${label}, ${detail}`}
		>
			<AppText>{label}</AppText>
			<AppText variant="caption">{detail}</AppText>
		</View>
	);
}

function SwitchRow({
	label,
	detail,
	value,
	onChange,
}: {
	label: string;
	detail: string;
	value: boolean;
	onChange: (value: boolean) => void;
}) {
	const colors = useTokens();
	return (
		<View
			style={{
				minHeight: 56,
				flexDirection: "row",
				alignItems: "center",
				gap: spacing.sm,
				paddingHorizontal: spacing.md,
				paddingVertical: spacing.sm,
			}}
		>
			<View style={{ flex: 1, gap: 2 }}>
				<AppText>{label}</AppText>
				<AppText variant="caption">{detail}</AppText>
			</View>
			<Switch
				accessibilityLabel={label}
				value={value}
				onValueChange={onChange}
				trackColor={{ true: colors.accentFill }}
			/>
		</View>
	);
}
