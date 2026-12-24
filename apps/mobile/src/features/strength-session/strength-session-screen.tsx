import { formatClock } from "@foundry/core";
import { HOSTED_WORKOUTS_ENABLED } from "@foundry/core/features";
/** The live strength session (APP-619 canvas): exercise cards and the Now card. */
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	Platform,
	Pressable,
	ScrollView,
	StyleSheet,
	useWindowDimensions,
	View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, type Id } from "../../convex/api";
import { useQuery } from "../../convex/query-cache";
import { haptics } from "../../feedback/haptics";
import { fmt, plural, useI18n } from "../../i18n";
import { spacing, useTokens } from "../../theme";
import { BackLink } from "../../ui/back-link";
import { SelectionMenu } from "../../ui/selection-menu";
import { AppText } from "../../ui/text";
import { useToast } from "../../ui/toast";
import { useChoice } from "../../ui/use-choice";
import { HostedSessionPanel } from "./components/hosted-session-panel";
import { SessionDock } from "./components/session-dock";
import { SessionExerciseBlock } from "./components/session-exercise-block";
import { SessionExercisePicker } from "./components/session-exercise-picker";
import { SessionGroupBlock } from "./components/session-group-block";
import { SessionProgress } from "./components/session-progress";
import { SessionQuickStart } from "./components/session-quick-start";
import { SessionRecap } from "./components/session-recap";
import { usePreviousSession } from "./data/previous-session";
import { useSessionActions } from "./data/session-actions";
import { useSessionWorkspace } from "./data/session-workspace";
import { useStrengthSessions } from "./data/strength-session-context";
import { formatRest } from "./session-format";
import {
	allRows,
	closeOpenClocks,
	findRow,
	loggedCount,
	openCount,
	recapOf,
	sessionExercises,
	unsavedEdits,
	workedCount,
} from "./session-plan";
import {
	type PickerRequest,
	SessionScreenContext,
	type SessionScreenValue,
} from "./session-screen-context";

const REST_OPTIONS = [60, 90, 120, 150, 180, 240, 300];
const LOG_GUARD_MS = 500;

/** Room the header's own buttons take: minimise, the menu and "Finish". */
const HEADER_BUTTONS = 260;

function SessionTitle({
	name,
	startTime,
	endTime,
	logged,
	online,
	wrap = false,
}: {
	name: string;
	startTime: number;
	/** An ended session shows how long it ran; its clock stops (APP-624). */
	endTime?: number;
	/** Working sets logged; undefined while an ended session's sets load. */
	logged: number | undefined;
	online: boolean;
	/** In the body at large text there is room to wrap; the header has none. */
	wrap?: boolean;
}) {
	const { locale, t } = useI18n();
	const copy = t.strength.plan;
	const colors = useTokens();
	const [now, setNow] = useState(Date.now);
	const ended = endTime !== undefined;
	useEffect(() => {
		if (ended) return;
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [ended]);
	const elapsed = Math.max(
		0,
		Math.floor(((endTime ?? now) - startTime) / 1000),
	);
	const time = formatClock(elapsed);
	const { width } = useWindowDimensions();
	return (
		<View
			style={
				wrap
					? undefined
					: [styles.title, { maxWidth: Math.max(120, width - HEADER_BUTTONS) }]
			}
			accessibilityRole="header"
			accessible
		>
			{/* A long name, like a Train now session's exercise, shrinks a little before it truncates (APP-884). */}
			<AppText
				variant="navTitle"
				numberOfLines={wrap ? undefined : 1}
				adjustsFontSizeToFit={!wrap}
				minimumFontScale={0.75}
			>
				{name}
			</AppText>
			<AppText
				variant="caption"
				numberOfLines={wrap ? undefined : 1}
				style={{ color: online ? colors.textMuted : colors.warn }}
			>
				{!online
					? copy.noConnection
					: logged === undefined
						? time
						: logged === 0
							? fmt(copy.headerNothing, { time })
							: fmt(plural(locale, logged, copy.headerProgress), { time })}
			</AppText>
		</View>
	);
}

export function StrengthSessionScreen() {
	const { id } = useLocalSearchParams<{ id?: Id<"workoutSessions"> }>();
	const active = useQuery(api.workoutSessions.getActive, id ? "skip" : {});
	const sessionId = id ?? active?._id;
	const workspace = useSessionWorkspace(sessionId);
	const actions = useSessionActions(workspace);
	const {
		session,
		plan,
		online,
		writable,
		own,
		catalog,
		getFacts,
		nameOf,
		data,
	} = workspace;
	const { locale, t } = useI18n();
	const strength = t.strength;
	const copy = strength.plan;
	const router = useRouter();
	const colors = useTokens();
	const insets = useSafeAreaInsets();
	const large = useWindowDimensions().fontScale >= 1.35;
	const toast = useToast();
	const choose = useChoice();
	const sessions = useStrengthSessions();
	const [picker, setPicker] = useState<PickerRequest | null>(null);
	const [recapOpen, setRecapOpen] = useState(false);
	const [finishing, setFinishing] = useState(false);
	const [dockHeight, setDockHeight] = useState(0);
	const lastLog = useRef(0);
	const previous = usePreviousSession(session && own ? session : null);
	const previousSets = previous?.sets ?? null;
	const push = router.push;
	const openEditor = useCallback(
		(rowId: string) => {
			if (!sessionId) return;
			push({ pathname: "/set-editor", params: { sessionId, rowId } });
		},
		[push, sessionId],
	);
	const openProfile = useCallback(
		(exerciseId: string, rowId?: string) => {
			if (!sessionId) return;
			push({
				pathname: "/set-editor/strength-profile",
				params: { sessionId, exerciseId, ...(rowId ? { rowId } : {}) },
			});
		},
		[push, sessionId],
	);
	const openManual = useCallback(
		(exerciseId: string) => {
			if (!sessionId || actions.blocked()) return;
			push({ pathname: "/session-manual", params: { sessionId, exerciseId } });
		},
		[actions, push, sessionId],
	);
	const openGroup = useCallback(
		(groupId: string) => {
			if (!sessionId) return;
			push({ pathname: "/session-group", params: { sessionId, groupId } });
		},
		[push, sessionId],
	);
	const confirmDelete = useCallback(
		(rowId: string) => {
			const row = findRow(actions.plan(), rowId);
			if (!row) return;
			if (!row.setId) {
				void actions.deleteRow(rowId);
				return;
			}
			void choose({
				title: copy.editor.deleteTitle,
				message: copy.editor.deleteLoggedMessage,
				confirm: { label: copy.rowDelete, destructive: true },
				cancel: copy.keepTraining,
			}).then((yes) => {
				if (yes) void actions.deleteRow(rowId);
			});
		},
		[actions, choose, copy],
	);
	const toggleRow = useCallback(
		(rowId: string) => {
			const row = findRow(actions.plan(), rowId);
			if (!row || Date.now() - lastLog.current < LOG_GUARD_MS) return;
			if (row.done) void actions.unlog(rowId);
			else {
				lastLog.current = Date.now();
				actions.logRow(rowId, openEditor);
			}
		},
		[actions, openEditor],
	);
	const context = useMemo<SessionScreenValue | null>(
		() =>
			plan
				? {
						workspace,
						actions,
						plan,
						openEditor,
						openProfile,
						openManual,
						openGroup,
						openPicker: setPicker,
						confirmDelete,
						toggleRow,
						previousSets,
					}
				: null,
		[
			actions,
			confirmDelete,
			openEditor,
			openGroup,
			openManual,
			openProfile,
			plan,
			previousSets,
			toggleRow,
			workspace,
		],
	);
	const minimise = useCallback(() => {
		if (router.canGoBack()) router.back();
		else router.replace("/train");
	}, [router]);
	const leave = useCallback(() => {
		if (router.canDismiss()) router.dismissAll();
		router.replace("/train");
	}, [router]);
	const wods = workspace.wods?.length ?? 0;
	const logged = plan ? loggedCount(plan) : 0;
	// An active header, the Finish prompt and the recap count what the progress strip
	// counts: working sets (APP-619, APP-624).
	const worked = plan ? workedCount(plan) : 0;
	// Ending a session clears the device's plan, so an ended one counts the
	// server's sets (APP-1453).
	const ended = Boolean(session && own && !workspace.active);
	const headerCount = ended
		? workspace.sets?.filter((set) => set.setType !== "warmup").length
		: worked;
	const open = plan ? openCount(plan) : 0;
	const name = session?.name ?? strength.freeSession;
	async function finish() {
		if (!plan || actions.blocked()) return;
		if (actions.refusePending(allRows(plan))) return;
		if (logged === 0 && wods === 0) {
			const yes = await choose({
				title: copy.finish.emptyTitle,
				message: copy.finish.emptyMessage,
				confirm: { label: copy.finish.emptyConfirm, destructive: true },
				cancel: copy.keepTraining,
			});
			if (yes && (await actions.cancelSession(false))) leave();
			return;
		}
		const edits = unsavedEdits(plan, workspace.drafts);
		if (open > 0 || edits > 0) {
			const yes = await choose({
				title: copy.finish.title,
				message: [
					open > 0 && plural(locale, open, copy.finish.open),
					edits > 0 && plural(locale, edits, copy.finish.unsavedEdits),
					plural(locale, worked, copy.finish.loggedCounts),
				]
					.filter(Boolean)
					.join(" "),
				confirm: { label: plural(locale, worked, copy.finish.confirmOpen) },
				cancel: copy.keepTraining,
			});
			if (!yes) return;
		}
		setRecapOpen(true);
	}
	async function confirmRecap() {
		// A send can fail or come back unresolved while the recap is open.
		if (actions.refusePending(allRows(actions.plan()))) {
			setRecapOpen(false);
			return;
		}
		setFinishing(true);
		const done = await actions.finishSession();
		setFinishing(false);
		if (!done) return;
		haptics.sessionSuccess();
		toast.success(fmt(copy.finish.saved, { name }));
		leave();
	}
	async function cancelWorkout() {
		if (actions.blocked()) return;
		if (actions.refuseUnresolved(allRows(actions.plan()))) return;
		const yes = await choose({
			title: copy.finish.cancelTitle,
			message: copy.finish.cancelMessage,
			confirm: { label: copy.cancelSession, destructive: true },
			cancel: copy.keepTraining,
		});
		if (yes && (await actions.cancelSession(logged > 0))) leave();
	}
	const restDefault = plan?.restDefault ?? 0;
	const startTime = session?.startTime;
	const endTime = session?.endTime;
	const headerTitle = useCallback(
		() =>
			// A null title falls back to the plain name; these two carry their own.
			recapOpen || large || startTime === undefined ? (
				<View />
			) : (
				<SessionTitle
					name={name}
					startTime={startTime}
					endTime={endTime}
					logged={headerCount}
					online={online}
				/>
			),
		[large, headerCount, name, online, recapOpen, startTime, endTime],
	);
	const menuGroups = [
		{
			options: [
				{ id: "add", label: copy.addExercise, symbol: "plus" as const },
			],
		},
		{
			title: fmt(copy.defaultRest, {
				time: formatRest(restDefault, t.common.duration),
			}),
			options: REST_OPTIONS.map((seconds) => ({
				id: `rest:${seconds}`,
				label: formatRest(seconds, t.common.duration),
				selected: seconds === restDefault,
			})),
		},
		{
			options: [
				{
					id: "cancel",
					label: copy.cancelSession,
					destructive: true,
					disabled: !writable,
				},
			],
		},
	];
	const onMenu = (option: string) => {
		if (option === "add") setPicker({ mode: "add" });
		else if (option === "cancel") void cancelWorkout();
		else if (option.startsWith("rest:"))
			actions.setRestDefault(Number(option.slice("rest:".length)));
	};
	const showChrome = Boolean(
		session && own && plan && !recapOpen && workspace.active,
	);
	// The latest handlers, so these options keep one identity between renders.
	const handlers = useRef({ finish, onMenu, menuGroups });
	handlers.current = { finish, onMenu, menuGroups };
	const screenOptions = useMemo(
		() => ({
			// Never toggle headerShown: on a modal that remounts the screen and
			// loses the open recap.
			title: name,
			headerTitle,
			headerTitleAlign: "left" as const,
			headerTransparent: Platform.OS === "ios",
			// Rows scroll under this small title; it has to stay readable.
			...(Platform.OS === "ios"
				? {
						headerBlurEffect: recapOpen
							? ("none" as const)
							: ("systemChromeMaterial" as const),
					}
				: {}),
			headerBackVisible: false,
			headerShadowVisible: false,
			...(Platform.OS === "android" && recapOpen
				? {
						headerLeft: () => (
							<Pressable
								accessibilityRole="button"
								accessibilityLabel={copy.finish.back}
								accessibilityState={{ disabled: finishing }}
								disabled={finishing}
								onPress={() => setRecapOpen(false)}
								style={styles.androidHeaderButton}
							>
								<AppText variant="control" style={{ color: colors.accent }}>
									{`‹ ${copy.finish.back}`}
								</AppText>
							</Pressable>
						),
					}
				: {}),
			...(Platform.OS === "android" && showChrome
				? {
						headerLeft: () => (
							<Pressable
								accessibilityRole="button"
								accessibilityLabel={copy.minimise}
								onPress={minimise}
								style={styles.androidHeaderButton}
							>
								<AppText variant="control">˅</AppText>
							</Pressable>
						),
						headerRight: () => (
							<View style={styles.androidHeaderRight}>
								<SelectionMenu
									trigger="ellipsis"
									label={copy.sessionMenu}
									accessibilityLabel={copy.sessionMenu}
									groups={handlers.current.menuGroups}
									onSelect={(option) => handlers.current.onMenu(option)}
								/>
								<Pressable
									accessibilityRole="button"
									onPress={() => void handlers.current.finish()}
									style={styles.androidHeaderButton}
								>
									<AppText variant="control" style={{ color: colors.accent }}>
										{copy.done}
									</AppText>
								</Pressable>
							</View>
						),
					}
				: {}),
		}),
		[
			colors.accent,
			copy,
			finishing,
			headerTitle,
			minimise,
			name,
			recapOpen,
			showChrome,
		],
	);
	return (
		<>
			<Stack.Screen options={screenOptions} />
			{Platform.OS === "ios" ? (
				<Stack.Toolbar placement="left">
					{recapOpen ? (
						<Stack.Toolbar.View hidesSharedBackground>
							<BackLink
								label={copy.finish.back}
								disabled={finishing}
								onPress={() => setRecapOpen(false)}
								testID="session-recap-back"
							/>
						</Stack.Toolbar.View>
					) : (
						<Stack.Toolbar.Button
							icon="chevron.down"
							tintColor={colors.accent}
							accessibilityLabel={copy.minimise}
							onPress={minimise}
						/>
					)}
				</Stack.Toolbar>
			) : null}
			{Platform.OS === "ios" && showChrome ? (
				<Stack.Toolbar placement="right">
					<Stack.Toolbar.Menu
						icon="ellipsis"
						tintColor={colors.accent}
						accessibilityLabel={copy.sessionMenu}
					>
						<Stack.Toolbar.MenuAction
							icon="plus"
							onPress={() => setPicker({ mode: "add" })}
						>
							{copy.addExercise}
						</Stack.Toolbar.MenuAction>
						<Stack.Toolbar.Menu
							title={fmt(copy.defaultRest, {
								time: formatRest(restDefault, t.common.duration),
							})}
							icon="timer"
						>
							{REST_OPTIONS.map((seconds) => (
								<Stack.Toolbar.MenuAction
									key={seconds}
									isOn={seconds === restDefault}
									onPress={() => actions.setRestDefault(seconds)}
								>
									{formatRest(seconds, t.common.duration)}
								</Stack.Toolbar.MenuAction>
							))}
						</Stack.Toolbar.Menu>
						<Stack.Toolbar.MenuAction
							destructive
							icon="xmark"
							disabled={!writable}
							onPress={() => void cancelWorkout()}
						>
							{copy.cancelSession}
						</Stack.Toolbar.MenuAction>
					</Stack.Toolbar.Menu>
					<Stack.Toolbar.Spacer width={8} />
					<Stack.Toolbar.Button
						variant="prominent"
						tintColor={colors.accentFill}
						onPress={() => void finish()}
					>
						{copy.done}
					</Stack.Toolbar.Button>
				</Stack.Toolbar>
			) : null}
			<View style={[styles.screen, { backgroundColor: colors.bg }]}>
				{ended ? (
					// Before the plan check: finishing elsewhere also clears the
					// device's plan, which would otherwise read as "checking" forever.
					// It scrolls: a long name at the largest text can outgrow the screen.
					<ScrollView
						testID="session-ended"
						alwaysBounceVertical={false}
						contentContainerStyle={[
							styles.message,
							styles.ended,
							{ paddingTop: insets.top + 64 },
						]}
					>
						{large && startTime !== undefined ? (
							<SessionTitle
								name={name}
								startTime={startTime}
								endTime={endTime}
								logged={headerCount}
								online={online}
								wrap
							/>
						) : null}
						<AppText>{strength.ended}</AppText>
					</ScrollView>
				) : !sessionId || !session || !own || !plan ? (
					<View style={[styles.message, { paddingTop: insets.top + 64 }]}>
						<AppText>
							{!sessionId
								? active === undefined
									? strength.checking
									: strength.noActive
								: data.session === undefined || (session && own)
									? strength.checking
									: strength.unavailable}
						</AppText>
					</View>
				) : recapOpen ? (
					<SessionRecap
						name={name}
						session={session}
						plan={closeOpenClocks(plan)}
						elapsedSeconds={Math.floor((Date.now() - session.startTime) / 1000)}
						recap={recapOf(closeOpenClocks(plan), getFacts)}
						getFacts={getFacts}
						nameOf={nameOf}
						exerciseOf={(exerciseId) =>
							catalog.find((item) => item._id === exerciseId)
						}
						busy={finishing}
						onConfirm={() => void confirmRecap()}
					/>
				) : context ? (
					<SessionScreenContext.Provider value={context}>
						<ScrollView
							contentInsetAdjustmentBehavior="automatic"
							keyboardShouldPersistTaps="handled"
							contentContainerStyle={[
								styles.content,
								{ paddingBottom: dockHeight + spacing.lg },
							]}
						>
							{large ? (
								<SessionTitle
									name={name}
									startTime={session.startTime}
									endTime={session.endTime}
									logged={worked}
									online={online}
									wrap
								/>
							) : null}
							{workspace.storageError ? (
								<AppText variant="footnote" accessibilityRole="alert">
									{copy.storageError}
								</AppText>
							) : null}
							{data.error ? (
								<AppText accessibilityRole="alert">
									{strength.unavailableHint}
								</AppText>
							) : null}
							{plan.order.length === 0 && workspace.sets && wods === 0 ? (
								<SessionQuickStart fallback={copy.emptyBody} />
							) : (
								<SessionProgress />
							)}
							{plan.order.map((entry) => {
								if (entry.kind === "exercise")
									return (
										<SessionExerciseBlock
											key={entry.exerciseId}
											exerciseId={entry.exerciseId}
										/>
									);
								const group = plan.groups[entry.groupId];
								return group ? (
									<SessionGroupBlock key={group.id} group={group} />
								) : null;
							})}
							{HOSTED_WORKOUTS_ENABLED ? (
								<HostedSessionPanel
									sessionId={sessionId}
									busy={false}
									writable={writable}
									write={(action) => sessions.run(sessionId, action)}
								/>
							) : null}
						</ScrollView>
						<SessionDock
							onHeight={setDockHeight}
							empty={plan.order.length === 0 && wods === 0}
						/>
						{picker ? (
							<SessionExercisePicker
								title={
									picker.mode === "swap"
										? copy.picker.titleSwap
										: picker.mode === "group"
											? copy.picker.titleGroup
											: copy.picker.title
								}
								exercises={catalog}
								inSession={sessionExercises(plan)}
								onClose={() => setPicker(null)}
								onPick={(exercise) => {
									const request = picker;
									setPicker(null);
									if (request.mode === "swap")
										void actions.swap(
											request.from,
											exercise._id,
											exercise.name,
										);
									else if (request.mode === "group")
										void actions.addExerciseToGroup(
											request.groupId,
											exercise._id,
											exercise.name,
										);
									else
										void actions.addExercise(
											exercise._id,
											openEditor,
											exercise.name,
										);
								}}
								onCreate={(exerciseName, kind) => {
									const request = picker;
									setPicker(null);
									void actions.createAndAdd(
										exerciseName,
										kind,
										request.mode === "swap" ? request.from : undefined,
										request.mode === "group" ? request.groupId : undefined,
										openEditor,
									);
								}}
							/>
						) : null}
					</SessionScreenContext.Provider>
				) : null}
			</View>
		</>
	);
}
const styles = StyleSheet.create({
	screen: { flex: 1 },
	title: { minWidth: 0 },
	message: { padding: spacing.md },
	ended: { gap: 10 },
	content: { paddingHorizontal: spacing.md, gap: 10 },
	androidHeaderButton: {
		minWidth: 44,
		minHeight: 44,
		alignItems: "center",
		justifyContent: "center",
	},
	androidHeaderRight: { flexDirection: "row", alignItems: "center", gap: 8 },
});
