/**
 * The post-session recap. Reads the finished session back from Convex so the
 * numbers shown are the ones actually stored.
 */
import {
	exerciseDelta,
	formatScore,
	isLoadedExercise,
	pastRecord,
	sessionImage,
	timedLookup,
	toKg,
	totalsOf,
} from "@foundry/core";
import type { ExerciseId } from "@foundry/core/exercises";
import { useMutation } from "convex/react";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { api, type Doc, type Id } from "../../../convex/api";
import { useOnline } from "../../../convex/online";
import { useQuery } from "../../../convex/query-cache";
import { useExercises } from "../../../data/exercises";
import {
	formatSessionDate,
	orderExercisesByFirstSet,
	useActiveSession,
	useSession,
	useSessionSets,
} from "../../../data/session-data";
import { fmt, localizeDecimal, useI18n } from "../../../i18n";
import { type Tokens, type, useThemedStyles } from "../../../theme";
import { PrimaryButton } from "../../../ui/button";
import { Eyebrow } from "../../../ui/coach";
import { useConfirm } from "../../../ui/confirm-dialog";
import { FormTextField } from "../../../ui/form";
import { RowNote } from "../../../ui/row-note";
import { SelectionMenu } from "../../../ui/selection-menu";
import { AppText } from "../../../ui/text";
import { useToast } from "../../../ui/toast";
import { useWriteFailureMessage } from "../../../ui/use-screen-write";
import {
	ExerciseChange,
	RecapHighlights,
} from "../../strength-session/components/session-recap";
import { spokenSet } from "../set-speech";
import { SessionShare } from "./session-share";

export function SessionSummaryScreen() {
	const errorMessage = useWriteFailureMessage();

	const styles = useThemedStyles(createStyles);
	const router = useRouter();
	const toast = useToast();
	const confirm = useConfirm();
	const { locale, t } = useI18n();
	const copy = t.workoutSummary;
	const params = useLocalSearchParams<{ id?: string }>();
	const sessionId = params.id as Id<"workoutSessions"> | undefined;

	const online = useOnline();
	const active = useActiveSession();
	const session = useSession(sessionId);
	const sets = useSessionSets(sessionId);
	const exercises = useExercises();
	const previous = useQuery(
		api.workoutSessions.previous,
		sessionId ? { id: sessionId } : "skip",
	);
	const repeat = useMutation(api.workoutSessions.repeat);
	const rename = useMutation(api.workoutSessions.rename);
	const [name, setName] = useState<string | null>(null);
	const removeSession = useMutation(api.workoutSessions.remove);
	const [busy, setBusy] = useState(false);

	const nameById = useMemo(() => {
		const map = new Map<ExerciseId, string>();
		for (const e of exercises ?? []) map.set(e._id, e.name);
		return map;
	}, [exercises]);

	const isTimed = useMemo(() => timedLookup(exercises ?? []), [exercises]);

	/** One group per exercise, in the order the session worked through them. */
	const groups = useMemo(() => {
		if (!sets) return [];
		return orderExercisesByFirstSet(sets).map((exerciseId) => ({
			exerciseId,
			name: nameById.get(exerciseId) ?? copy.exercise,
			sets: sets.filter((s) => s.exerciseId === exerciseId),
		}));
	}, [sets, nameById, copy.exercise]);

	const remove = async () => {
		if (!sessionId || busy) return;
		const confirmed = await confirm({
			title: copy.deleteTitle,
			message: copy.deleteMessage,
			confirmLabel: copy.delete,
			destructive: true,
		});
		if (!confirmed) return;
		setBusy(true);
		try {
			await removeSession({ id: sessionId });
			router.back();
		} catch (error) {
			toast.error(errorMessage(error, copy.deleteError));
		} finally {
			setBusy(false);
		}
	};

	if (session === undefined || sets === undefined) {
		return (
			<View style={[styles.root, styles.centered]}>
				<AppText variant="caption">{copy.loading}</AppText>
			</View>
		);
	}

	if (session === null) {
		return (
			<View style={[styles.root, styles.centered]}>
				<AppText variant="heading">{copy.notFound}</AppText>
				<Pressable
					accessibilityRole="button"
					onPress={() => router.back()}
					style={styles.ghostBtn}
				>
					<AppText style={styles.ghostText}>{copy.back}</AppText>
				</Pressable>
			</View>
		);
	}

	const cancelled = session.status === "cancelled";
	const image = sessionImage(session, sets, locale, copy.image);
	const today = totalsOf(
		sets,
		session.endTime
			? Math.round((session.endTime - session.startTime) / 1000)
			: null,
		isTimed,
	);
	const before = previous?.sets
		? totalsOf(previous.sets, previous.durationSeconds, isTimed)
		: null;
	const finish = t.strength.plan.finish;
	const exerciseOf = (id: string) => exercises?.find((e) => e._id === id);
	const records = groups.flatMap((group) => {
		const record = pastRecord(
			group.sets,
			exerciseOf(group.exerciseId),
			session.exercises?.find((e) => e.exerciseId === group.exerciseId)
				?.references,
		);
		return record ? [{ ...record, exerciseId: group.exerciseId }] : [];
	});
	const submit = async () => {
		if (busy || !sessionId) return;
		setBusy(true);
		try {
			if (!online && (name !== null || !active)) {
				toast.error(t.training.onlineRequired);
				return;
			}
			if (name !== null) {
				await rename({ id: sessionId, name });
				setName(null);
				return;
			}
			const result = active
				? { existing: true, sessionId: active._id }
				: await repeat({ id: sessionId });
			if (
				!result.existing ||
				(await confirm({
					title: copy.active,
					confirmLabel: copy.resume,
					cancelLabel: copy.cancel,
				}))
			)
				router.replace({
					pathname: "/session",
					params: { id: result.sessionId },
				});
		} catch (error) {
			toast.error(errorMessage(error, copy.failed));
		} finally {
			setBusy(false);
		}
	};

	return (
		<>
			<Stack.Screen
				options={{
					headerRight: () => (
						<SelectionMenu
							trigger="ellipsis"
							label={copy.more}
							accessibilityLabel={copy.more}
							disabled={busy || name !== null}
							groups={[
								{
									options: [
										{ id: "edit", label: copy.edit },
										{ id: "delete", label: copy.delete, destructive: true },
									],
								},
							]}
							onSelect={(action) =>
								action === "edit" ? setName(session.name ?? "") : void remove()
							}
						/>
					),
				}}
			/>
			<ScrollView
				contentInsetAdjustmentBehavior="automatic"
				style={styles.root}
				contentContainerStyle={styles.content}
				keyboardShouldPersistTaps="handled"
				showsVerticalScrollIndicator={false}
			>
				<View style={styles.badgeRow}>
					<View style={[styles.badge, cancelled ? styles.badgeMuted : null]}>
						<AppText
							style={cancelled ? styles.badgeMutedText : styles.badgeText}
						>
							{cancelled ? copy.cancelled : copy.complete}
						</AppText>
					</View>
				</View>
				{name === null ? (
					<AppText style={styles.h1}>
						{session.name ?? copy.freeSession}
					</AppText>
				) : (
					<>
						<FormTextField
							autoFocus
							label={copy.name}
							value={name}
							onChangeText={setName}
							maxLength={200}
							editable={!busy}
						/>
						<PrimaryButton
							label={copy.save}
							disabled={!name.trim()}
							loading={busy}
							onPress={() => void submit()}
						/>
						<Pressable
							accessibilityRole="button"
							disabled={busy}
							style={styles.ghostBtn}
							onPress={() => setName(null)}
						>
							<AppText>{copy.cancel}</AppText>
						</Pressable>
					</>
				)}
				<AppText style={styles.muted}>
					{formatSessionDate(session.date, locale)}
				</AppText>
				<RecapHighlights
					today={today}
					before={before}
					records={records}
					nameOf={(id) => nameById.get(id as ExerciseId) ?? copy.exercise}
					getFacts={(id) => {
						const exercise = exerciseOf(id);
						return {
							timed: isTimed(id),
							bodyweight: exercise ? !isLoadedExercise(exercise) : false,
						};
					}}
				/>
				{groups.length === 0 ? (
					<AppText style={styles.muted}>{copy.noSets}</AppText>
				) : (
					<>
						<Eyebrow>
							{previous?.sets
								? fmt(finish.exercisesVs, {
										date: formatSessionDate(previous.date, locale),
									})
								: copy.exercises}
						</Eyebrow>
						<View style={styles.list}>
							{groups.map((group) => (
								<ExerciseRecap
									key={group.exerciseId}
									name={group.name}
									change={
										<ExerciseChange
											delta={
												before?.top[group.exerciseId]
													? exerciseDelta(
															group.exerciseId,
															isTimed(group.exerciseId),
															today,
															before,
															finish,
															locale,
														)
													: null
											}
										/>
									}
									sets={group.sets}
									timed={isTimed(group.exerciseId)}
								/>
							))}
						</View>
					</>
				)}

				<SessionWodResults sessionId={sessionId} />
				{sets.some(
					(set) => set.setType !== "warmup" && !set.performanceVerified,
				) ? (
					<AppText style={styles.muted}>{copy.unverified}</AppText>
				) : null}

				{name === null ? (
					<PrimaryButton
						label={copy.repeat}
						loading={busy}
						onPress={() => void submit()}
					/>
				) : null}
				{name === null && image ? (
					<SessionShare
						key={JSON.stringify([session._id, image])}
						image={image}
					/>
				) : null}
			</ScrollView>
		</>
	);
}

/** WOD scores logged against this session; nothing when it had none. */
function SessionWodResults({
	sessionId,
}: {
	sessionId: Id<"workoutSessions"> | undefined;
}) {
	const styles = useThemedStyles(createStyles);
	const copy = useI18n().t.workoutSummary;
	const results = useQuery(
		api.wodResults.listForSession,
		sessionId ? { sessionId } : "skip",
	);
	const wods = useQuery(api.wods.list, {});

	if (!results || results.length === 0) return null;

	const nameById = new Map((wods ?? []).map((w) => [w._id, w]));

	return (
		<>
			<Eyebrow>{copy.wodResults}</Eyebrow>
			<View style={styles.list}>
				{results.map((r) => {
					const wod = nameById.get(r.wodId);
					return (
						<View key={r._id} style={styles.card}>
							<AppText style={styles.rowTitle}>{wod?.name ?? "WOD"}</AppText>
							<AppText style={styles.rowSub}>
								{wod ? formatScore(wod.type, r) : "—"} ·{" "}
								{r.rxScaled === "rx" ? copy.rx : copy.scaled}
							</AppText>
						</View>
					);
				})}
			</View>
		</>
	);
}

function ExerciseRecap({
	change,
	name,
	sets,
	timed,
}: {
	change: React.ReactNode;
	name: string;
	sets: Doc<"sets">[];
	/** A hold: each set's count is seconds. */
	timed: boolean;
}) {
	const styles = useThemedStyles(createStyles);
	const { t, locale } = useI18n();
	const copy = t.workoutSummary;
	const strength = t.strength;
	const unitLabel = {
		kg: strength.plan.editor.unitKg,
		lbs: strength.plan.editor.unitLbs,
	};
	// "Best" is the heaviest set in kg, matching the web. Not the same as the highest
	// estimated 1RM — a heavy double can out-rank a heavier single there.
	const best = sets.reduce(
		(top, s) => (toKg(s.weight, s.unit) > toKg(top.weight, top.unit) ? s : top),
		sets[0],
	);

	return (
		<View style={styles.card}>
			<View style={styles.exerciseHeader}>
				<AppText style={[styles.rowTitle, { flexShrink: 1 }]}>{name}</AppText>
				{change}
			</View>
			<View style={styles.chipWrap}>
				{sets.map((s, index) => {
					const warmup = s.setType === "warmup";
					const note = s.notes?.trim() ?? "";
					const load = `${localizeDecimal(String(s.weight), locale)} ${unitLabel[s.unit]}`;
					const text = timed
						? s.weight > 0
							? `+${load} × ${fmt(copy.secondsOnly, { seconds: s.reps })}`
							: fmt(copy.secondsOnly, { seconds: s.reps })
						: s.weight > 0
							? `${load} × ${s.reps}`
							: fmt(copy.repsOnly, { reps: s.reps });
					return (
						<View
							key={s._id}
							accessible
							accessibilityLabel={spokenSet(
								{
									number: index + 1,
									timed,
									weight: s.weight,
									unit: s.unit,
									reps: s.reps,
									setType: s.setType,
									rpe: s.rpe,
									note,
								},
								strength,
								locale,
							)}
							style={note ? styles.noteSet : undefined}
						>
							<View style={[styles.setChip, warmup && styles.warmupChip]}>
								<AppText
									style={[styles.setChipText, warmup && styles.warmupChipText]}
								>
									{text}
								</AppText>
							</View>
							<RowNote note={note} style={styles.chipNote} />
						</View>
					);
				})}
			</View>
			{best && best.weight > 0 && !timed ? (
				<AppText style={styles.rowSub}>
					{fmt(copy.best, {
						weight: localizeDecimal(String(best.weight), locale),
						unit: unitLabel[best.unit],
						reps: best.reps,
					})}
				</AppText>
			) : null}
		</View>
	);
}

const createStyles = (colors: Tokens) =>
	StyleSheet.create({
		root: { flex: 1, backgroundColor: colors.bg },
		content: { padding: 20, paddingTop: 16, gap: 12, paddingBottom: 60 },
		centered: { alignItems: "center", justifyContent: "center", gap: 12 },
		badgeRow: {
			flexDirection: "row",
			alignItems: "center",
			justifyContent: "space-between",
		},
		badge: {
			paddingVertical: 6,
			paddingHorizontal: 12,
			borderRadius: 9999,
			backgroundColor: colors.accentDim,
			borderWidth: 1,
			borderColor: colors.accent,
		},
		badgeText: {
			fontSize: type.micro.fontSize,
			fontWeight: "800",
			color: colors.accent,
		},
		badgeMuted: {
			backgroundColor: colors.surface2,
			borderColor: colors.borderStrong,
		},
		badgeMutedText: {
			fontSize: type.micro.fontSize,
			fontWeight: "800",
			color: colors.textMuted,
		},
		h1: {
			fontSize: type.title.fontSize,
			fontWeight: "800",
			color: colors.text,
		},
		muted: { fontSize: type.footnote.fontSize, color: colors.textMuted },

		list: { gap: 8 },
		card: {
			gap: 6,
			backgroundColor: colors.surface,
			borderRadius: 14,
			padding: 12,
		},
		rowTitle: {
			fontSize: type.table.fontSize,
			fontWeight: "700",
			color: colors.text,
		},
		rowSub: { fontSize: type.caption.fontSize, color: colors.textMuted },
		exerciseHeader: {
			flexDirection: "row",
			alignItems: "center",
			justifyContent: "space-between",
			gap: 8,
		},
		chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
		noteSet: { width: "100%", gap: 4 },
		chipNote: { paddingHorizontal: 9 },
		setChip: {
			alignSelf: "flex-start",
			paddingVertical: 4,
			paddingHorizontal: 9,
			borderRadius: 9999,
			backgroundColor: colors.surface2,
		},
		setChipText: {
			fontSize: type.micro.fontSize,
			fontWeight: "700",
			color: colors.text,
		},
		warmupChip: { backgroundColor: colors.warnSoft },
		warmupChipText: { color: colors.warn },
		ghostBtn: {
			minHeight: 44,
			paddingHorizontal: 20,
			borderRadius: 9999,
			borderWidth: 1,
			borderColor: colors.borderStrong,
			alignItems: "center",
			justifyContent: "center",
		},
		ghostText: {
			fontSize: type.footnote.fontSize,
			fontWeight: "800",
			color: colors.text,
		},
	});
