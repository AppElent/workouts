/**
 * Body metrics. Every field is optional but the backend rejects an entry with
 * none, so Save stays disabled until something is filled in. Ranges are left
 * to the server.
 */
import { countsAsWeight, deviceUtcOffsetMinutes } from "@foundry/core";
import { useMutation } from "convex/react";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { api, type Id } from "../../../convex/api";
import { useQuery } from "../../../convex/query-cache";
import { appleHealthAvailable } from "../../../data/apple-health";
import { formatSessionDate } from "../../../data/session-data";
import { dateLocale, parseLocalizedDecimal, useI18n } from "../../../i18n";
import {
	opacity,
	radius,
	spacing,
	type Tokens,
	type,
	useThemedStyles,
	useTokens,
} from "../../../theme";
import { GhostButton } from "../../../ui/button";
import { TrendChart } from "../../../ui/chart";
import { Eyebrow, StatBox } from "../../../ui/coach";
import { useConfirm } from "../../../ui/confirm-dialog";
import { AppText } from "../../../ui/text";
import { useScreenWrite } from "../../../ui/use-screen-write";

export function BodyMetricsPanel() {
	const write = useScreenWrite();
	const colors = useTokens();
	const styles = useThemedStyles(createStyles);
	const confirm = useConfirm();
	const { t, locale } = useI18n();
	const copy = t.bodyMetrics;
	const router = useRouter();
	// The server needs the phone's offset to know which Health weight a
	// hand-logged one of the same day outranks.
	const [utcOffsetMinutes] = useState(deviceUtcOffsetMinutes);
	const [healthAvailable] = useState(appleHealthAvailable);
	const entries = useQuery(api.bodyMetrics.list, { utcOffsetMinutes });
	const [cursors, setCursors] = useState<string[]>([]);
	const history = useQuery(api.bodyMetrics.history, {
		utcOffsetMinutes,
		cursor: cursors[cursors.length - 1] ?? null,
	});
	const older = () => {
		if (history && !history.isDone)
			setCursors([...cursors, history.continueCursor]);
	};
	const newer = () => setCursors(cursors.slice(0, -1));
	const addEntry = useMutation(api.bodyMetrics.add);
	const removeEntry = useMutation(api.bodyMetrics.remove);

	const [weight, setWeight] = useState("");
	const [bodyFat, setBodyFat] = useState("");
	const [notes, setNotes] = useState("");
	const busy = write.isPending("save");

	// `list` comes back newest-first; a trend reads left-to-right in time.
	const weightPoints = useMemo(
		() =>
			[...(entries ?? [])].reverse().flatMap((e) =>
				countsAsWeight(e)
					? [
							{
								value: e.weight,
								label: new Date(e.date).toLocaleDateString(dateLocale(locale), {
									day: "numeric",
									month: "short",
								}),
							},
						]
					: [],
			),
		[entries, locale],
	);

	// The card shows the latest counted weight and the latest body fat, which
	// may come from different rows (a Health weight, a hand-logged body fat).
	const latestWeight = entries?.find(countsAsWeight);
	const latestBodyFat = entries?.find((e) => e.bodyFatPct !== undefined);
	const canSave =
		!busy &&
		(parseLocalizedDecimal(weight) !== undefined ||
			parseLocalizedDecimal(bodyFat) !== undefined);

	const save = async () => {
		if (!canSave) return;
		const saved = await write.run(
			copy.saveError,
			async () => {
				await addEntry({
					weight: parseLocalizedDecimal(weight),
					bodyFatPct: parseLocalizedDecimal(bodyFat),
					unit: "kg",
					notes: notes.trim() === "" ? undefined : notes.trim(),
				});
				return true;
			},
			{ key: "save" },
		);
		if (!saved) return;
		setCursors([]);
		setWeight("");
		setBodyFat("");
		setNotes("");
	};

	const remove = async (id: Id<"bodyMetrics">, date: number) => {
		const confirmed = await confirm({
			title: copy.deleteTitle,
			message: formatSessionDate(date, locale),
			confirmLabel: copy.deleteEntry,
			destructive: true,
		});
		if (!confirmed) return;
		await write.run(copy.deleteError, () => removeEntry({ id }), { key: id });
	};

	return (
		<>
			{entries && entries.length > 0 ? (
				<View style={styles.statRow}>
					<StatBox
						value={latestWeight ? String(latestWeight.weight) : "—"}
						unit={latestWeight ? latestWeight.unit : undefined}
						label={copy.weight}
					/>
					<StatBox
						value={
							latestBodyFat?.bodyFatPct !== undefined
								? String(latestBodyFat.bodyFatPct)
								: "—"
						}
						unit={latestBodyFat?.bodyFatPct !== undefined ? "%" : undefined}
						label={copy.bodyFat}
					/>
				</View>
			) : null}

			<TrendChart title={copy.weightOverTime} points={weightPoints} />

			<Eyebrow>{copy.logEntry}</Eyebrow>
			<View style={styles.formRow}>
				<TextInput
					value={weight}
					onChangeText={setWeight}
					placeholder={copy.weightPlaceholder}
					placeholderTextColor={colors.textFaint}
					style={[styles.input, styles.flex]}
					keyboardType="decimal-pad"
				/>
				<TextInput
					value={bodyFat}
					onChangeText={setBodyFat}
					placeholder={copy.bodyFatPlaceholder}
					placeholderTextColor={colors.textFaint}
					style={[styles.input, styles.flex]}
					keyboardType="decimal-pad"
				/>
			</View>
			<TextInput
				value={notes}
				onChangeText={setNotes}
				placeholder={copy.notes}
				placeholderTextColor={colors.textFaint}
				style={styles.input}
			/>
			<Pressable
				accessibilityRole="button"
				accessibilityState={{ disabled: !canSave }}
				onPress={() => void save()}
				disabled={!canSave}
				style={[styles.submit, !canSave && styles.dimmed]}
			>
				<AppText style={styles.submitText}>
					{busy ? copy.saving : copy.save}
				</AppText>
			</Pressable>

			{entries === undefined || !history ? (
				<AppText style={styles.muted}>{copy.loading}</AppText>
			) : entries.length === 0 ? (
				<View style={{ gap: spacing.sm }}>
					<AppText style={styles.muted}>{copy.empty}</AppText>
					{healthAvailable ? (
						<Pressable
							accessibilityRole="button"
							onPress={() => router.push("/apple-health")}
							hitSlop={8}
						>
							<AppText style={{ color: colors.accent }}>
								{t.appleHealth.emptyLink}
							</AppText>
						</Pressable>
					) : null}
				</View>
			) : (
				<>
					<Eyebrow>{copy.history}</Eyebrow>
					<View style={styles.list}>
						{history?.page.map((e) => (
							<View key={e._id} style={styles.row}>
								<View style={styles.flex}>
									<AppText variant="body" style={styles.rowTitle}>
										{e.weight !== undefined ? `${e.weight} ${e.unit}` : "—"}
										{e.bodyFatPct !== undefined ? ` · ${e.bodyFatPct}%` : ""}
									</AppText>
									<AppText variant="caption">
										{formatSessionDate(e.date, locale)}
										{e.source === "appleHealth"
											? ` · ${copy.sourceAppleHealth}`
											: ""}
										{e.weightNotCounted ? ` · ${copy.weightNotCounted}` : ""}
										{e.notes ? ` · ${e.notes}` : ""}
									</AppText>
								</View>
								<Pressable
									onPress={() => void remove(e._id, e.date)}
									hitSlop={12}
									accessibilityRole="button"
									accessibilityLabel={copy.deleteEntry}
								>
									<AppText variant="caption" style={styles.delete}>
										{copy.delete}
									</AppText>
								</Pressable>
							</View>
						))}
					</View>
					{cursors.length > 0 ? (
						<GhostButton label={copy.newer} onPress={newer} />
					) : null}
					{!history.isDone ? (
						<GhostButton label={copy.older} onPress={older} />
					) : null}
				</>
			)}
		</>
	);
}

const createStyles = (colors: Tokens) =>
	StyleSheet.create({
		statRow: { flexDirection: "row", gap: spacing.sm },
		flex: { flex: 1 },
		formRow: { flexDirection: "row", gap: spacing.sm },
		input: {
			minHeight: 48,
			borderRadius: radius.lg,
			paddingHorizontal: spacing.md,
			backgroundColor: colors.surface,
			borderWidth: 1,
			borderColor: colors.border,
			color: colors.text,
			fontSize: type.body.fontSize,
		},
		submit: {
			height: 48,
			borderRadius: radius.pill,
			backgroundColor: colors.accentFill,
			alignItems: "center",
			justifyContent: "center",
		},
		submitText: {
			fontSize: type.body.fontSize,
			fontWeight: "800",
			color: colors.onAccent,
		},
		dimmed: { opacity: opacity.disabled },
		muted: { fontSize: type.footnote.fontSize, color: colors.textMuted },
		list: { gap: spacing.sm },
		row: {
			flexDirection: "row",
			alignItems: "center",
			gap: spacing.sm,
			backgroundColor: colors.surface,
			borderRadius: radius.lg,
			padding: spacing.md,
		},
		rowTitle: { fontWeight: "700" },
		delete: { color: colors.danger, fontWeight: "700" },
	});
