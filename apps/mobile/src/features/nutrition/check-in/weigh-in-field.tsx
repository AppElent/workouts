import { useMutation } from "convex/react";
import { useState } from "react";
import { TextInput, View } from "react-native";
import { api } from "../../../convex/api";
import { parseLocalizedDecimal, useI18n } from "../../../i18n";
import { radius, spacing, type, useTokens } from "../../../theme";
import { PrimaryButton } from "../../../ui/button";
import { AppText } from "../../../ui/text";
import { useToast } from "../../../ui/toast";
import { useLargeText } from "../../../ui/use-large-text";
import { useScreenWrite } from "../../../ui/use-screen-write";

/** A plausible adult body weight; the server keeps its own wider limits. */
const MIN_KG = 20;
const MAX_KG = 400;

/**
 * One field and one tap: today's weight in kg, saved to Body (APP-1221).
 * Shown only while today's weigh-in is missing; the caller hides it after.
 * The label sits above the field, not in it: a placeholder in the field's
 * large type cut "Gewicht vandaag" short on a narrow phone (APP-2238).
 */
export function WeighInField({ testID }: { testID?: string }) {
	const large = useLargeText();
	const colors = useTokens();
	const copy = useI18n().t.checkIn;
	const toast = useToast();
	const write = useScreenWrite();
	const add = useMutation(api.bodyMetrics.add);
	const [text, setText] = useState("");
	const value = parseLocalizedDecimal(text);
	const busy = write.isPending("weigh-in");
	const save = async () => {
		if (value === undefined || busy) return;
		if (value < MIN_KG || value > MAX_KG) {
			toast.error(copy.invalidWeight);
			return;
		}
		const saved = await write.run(
			copy.saveError,
			async () => {
				await add({ weight: value, unit: "kg" });
				return true;
			},
			{ key: "weigh-in" },
		);
		if (!saved) return;
		setText("");
		toast.success(copy.saved);
	};
	return (
		<View testID={testID} style={{ gap: spacing.xs }}>
			<AppText variant="caption" importantForAccessibility="no">
				{copy.weightToday}
			</AppText>
			<View
				style={{
					flexDirection: large ? "column" : "row",
					alignItems: large ? "stretch" : "center",
					gap: spacing.sm,
				}}
			>
				<View
					style={{
						flex: large ? undefined : 1,
						flexDirection: "row",
						alignItems: "center",
						minHeight: 44,
						paddingHorizontal: spacing.md,
						borderRadius: radius.lg,
						borderCurve: "continuous",
						backgroundColor: colors.surface2,
					}}
				>
					<TextInput
						testID={testID ? `${testID}-input` : undefined}
						value={text}
						onChangeText={setText}
						accessibilityLabel={copy.weightLabel}
						keyboardType="decimal-pad"
						returnKeyType="done"
						onSubmitEditing={save}
						editable={!busy}
						style={{
							...type.heading,
							flex: 1,
							color: colors.text,
							paddingVertical: 10,
						}}
					/>
					<AppText variant="caption">kg</AppText>
				</View>
				<PrimaryButton
					testID={testID ? `${testID}-save` : undefined}
					label={copy.save}
					onPress={save}
					disabled={value === undefined}
					loading={busy}
				/>
			</View>
		</View>
	);
}
