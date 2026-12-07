import { useMutation } from "convex/react";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { Pressable, Switch, View } from "react-native";
import { api, type Id } from "../../convex/api";
import { useQuery } from "../../convex/query-cache";
import { fmt, useI18n } from "../../i18n";
import { spacing, useTokens } from "../../theme";
import { useConfirm } from "../../ui/confirm-dialog";
import { FormScreen, FormSection } from "../../ui/form";
import { AppText } from "../../ui/text";
import { useToast } from "../../ui/toast";
import type { WatchModule } from "./watch-context";
import {
	changeWatchSettings,
	unpairWatch,
	useWatchState,
	useWatchStore,
	watchCanPair,
} from "./watch-pairing";

/** Profile › Apple Watch (`designs/watch/watch_final.md` › iPhone). */
export function AppleWatchScreen() {
	const { t, locale } = useI18n();
	const c = t.appleWatch;
	const colors = useTokens();
	const confirm = useConfirm();
	const toast = useToast();
	const { settings, deviceId } = useWatchStore();
	const watch = useWatchState();
	const devices = useQuery(api.watch.devices, {});
	const revoke = useMutation(api.watch.revoke);
	const [busy, setBusy] = useState(false);
	const device = devices?.find((row) => row.deviceId === deviceId);

	async function save(change: Parameters<typeof changeWatchSettings>[0]) {
		try {
			await changeWatchSettings(change);
		} catch {
			toast.error(c.saveError);
		}
	}

	function toggleModule(module: WatchModule, on: boolean) {
		const modules = on
			? (["training", "today"] as const).filter(
					(m) => m === module || settings.modules.includes(m),
				)
			: settings.modules.filter((m) => m !== module);
		void save({ modules: [...modules] });
	}

	async function unpair() {
		if (
			!(await confirm({
				title: c.unpairTitle,
				message: c.unpairMessage,
				confirmLabel: c.unpair,
				cancelLabel: c.cancel,
				destructive: true,
			}))
		)
			return;
		setBusy(true);
		try {
			await unpairWatch((args) =>
				revoke({ deviceId: args.deviceId as Id<"watchDevices"> }),
			);
		} catch {
			toast.error(c.unpairError);
		} finally {
			setBusy(false);
		}
	}

	const seen = device?.lastSeenAt
		? fmt(c.lastSeen, {
				when: new Date(device.lastSeenAt).toLocaleString(locale, {
					dateStyle: "medium",
					timeStyle: "short",
				}),
			})
		: c.neverSeen;
	const paired = deviceId !== null;
	const waiting = !paired && !settings.unpaired && watchCanPair(watch);

	return (
		<FormScreen avoidKeyboard={false}>
			<FormSection>
				<View
					accessible
					accessibilityLabel={
						paired ? `${c.paired}, ${seen}` : waiting ? c.pairing : c.notPaired
					}
					style={{
						flexDirection: "row",
						alignItems: "center",
						gap: spacing.md,
						padding: spacing.md,
						minHeight: 64,
					}}
				>
					<View
						style={{
							width: 36,
							height: 36,
							borderRadius: 8,
							borderCurve: "continuous",
							backgroundColor: paired ? colors.tileGreen : colors.surface2,
							alignItems: "center",
							justifyContent: "center",
						}}
					>
						<SymbolView
							name={{
								ios: "applewatch",
								android: "watch",
								web: "watch",
							}}
							tintColor={paired ? "#ffffff" : colors.textMuted}
							size={22}
						/>
					</View>
					<View style={{ flex: 1, gap: 2 }}>
						<AppText variant="heading">
							{paired ? c.paired : waiting ? c.pairing : c.notPaired}
						</AppText>
						<AppText variant="footnote">{paired ? seen : c.install}</AppText>
					</View>
				</View>
			</FormSection>
			{paired ? (
				<>
					<FormSection title={c.onWatch}>
						<SwitchRow
							label={c.moduleTraining}
							value={settings.modules.includes("training")}
							disabled={
								settings.modules.length === 1 &&
								settings.modules[0] === "training"
							}
							onChange={(on) => toggleModule("training", on)}
						/>
						<SwitchRow
							label={c.moduleToday}
							value={settings.modules.includes("today")}
							disabled={
								settings.modules.length === 1 && settings.modules[0] === "today"
							}
							onChange={(on) => toggleModule("today", on)}
						/>
					</FormSection>
					<FormSection title={c.training} footer={c.restHelp}>
						<SwitchRow
							label={c.restTap}
							value={settings.restTap}
							onChange={(restTap) => void save({ restTap })}
						/>
					</FormSection>
					<FormSection>
						<ActionRow
							label={c.unpair}
							color={colors.danger}
							disabled={busy}
							onPress={() => void unpair()}
						/>
					</FormSection>
				</>
			) : settings.unpaired ? (
				<FormSection>
					<ActionRow
						label={c.repair}
						color={colors.accent}
						onPress={() => void save({ unpaired: false })}
					/>
				</FormSection>
			) : null}
		</FormScreen>
	);
}

function SwitchRow({
	label,
	value,
	disabled = false,
	onChange,
}: {
	label: string;
	value: boolean;
	disabled?: boolean;
	onChange: (value: boolean) => void;
}) {
	const colors = useTokens();
	return (
		<View
			style={{
				minHeight: 48,
				flexDirection: "row",
				alignItems: "center",
				gap: spacing.sm,
				paddingHorizontal: spacing.md,
			}}
		>
			<AppText style={{ flex: 1 }}>{label}</AppText>
			<Switch
				accessibilityLabel={label}
				value={value}
				disabled={disabled}
				onValueChange={onChange}
				trackColor={{ true: colors.accentFill }}
			/>
		</View>
	);
}

function ActionRow({
	label,
	color,
	disabled = false,
	onPress,
}: {
	label: string;
	color: string;
	disabled?: boolean;
	onPress: () => void;
}) {
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={label}
			accessibilityState={{ disabled }}
			disabled={disabled}
			onPress={onPress}
			style={{ minHeight: 48, justifyContent: "center", padding: spacing.md }}
		>
			<AppText style={{ color }}>{label}</AppText>
		</Pressable>
	);
}
