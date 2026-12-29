import { useMutation } from "convex/react";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { View } from "react-native";
import { api } from "../../../convex/api";
import { useOnline } from "../../../convex/online";
import { useQuery } from "../../../convex/query-cache";
import { useActiveSession } from "../../../data/session-data";
import { fmt, useI18n } from "../../../i18n";
import { spacing } from "../../../theme";
import { PrimaryButton } from "../../../ui/button";
import { Card, Eyebrow } from "../../../ui/coach";
import { TextAction } from "../../../ui/form";
import { AppText } from "../../../ui/text";
import { useToast } from "../../../ui/toast";
import { useLargeText } from "../../../ui/use-large-text";
import { useWriteFailureMessage } from "../../../ui/use-screen-write";
import { useStartStrengthSession } from "../use-start-strength-session";
import { formatTopSet } from "./rotation-format";

/** A Skip within this long of the last one settling is a double tap. */
const SKIP_REPEAT_MS = 800;

/**
 * Next up (APP-1224, `designs/app/rotation_final.md`): the rotation's next
 * routine with its top set, Start and Skip. Home and Train show it only with
 * a rotation and while no session is active, or might be.
 */
export function NextUpCard() {
	const router = useRouter();
	const large = useLargeText();
	const errorMessage = useWriteFailureMessage();
	const toast = useToast();
	const { locale, t } = useI18n();
	const copy = t.rotation;
	const rotation = useQuery(api.rotation.get, {});
	// The active session and connection only; Home must not load every routine.
	const active = useActiveSession();
	const online = useOnline();
	const data = { active, online };
	const { start, pending } = useStartStrengthSession(data);
	const skipRotation = useMutation(api.rotation.skip);
	const skipping = useRef(false);
	/** When the last skip settled: a second tap right after it is the same intent. */
	const settledAt = useRef(0);
	const [busy, setBusy] = useState(false);
	const next = rotation?.next;
	if (!rotation || !next || data.active !== null) return null;
	async function play() {
		if (!next) return;
		const id = await start({ routineId: next.routineId });
		if (id) router.push({ pathname: "/session", params: { id } });
	}
	async function skip() {
		if (
			!rotation ||
			!next ||
			skipping.current ||
			Date.now() - settledAt.current < SKIP_REPEAT_MS
		)
			return;
		if (!data.online) {
			toast.error(t.training.onlineRequired);
			return;
		}
		skipping.current = true;
		setBusy(true);
		try {
			await skipRotation({
				fromIndex: rotation.nextIndex,
				routineId: next.routineId,
			});
			// Only a skip that went through holds off the next tap.
			settledAt.current = Date.now();
		} catch (error) {
			toast.error(errorMessage(error, copy.skipError));
		} finally {
			skipping.current = false;
			setBusy(false);
		}
	}
	const top = next.topSet;
	return (
		<Card style={{ gap: spacing.sm }}>
			<View testID="next-up" style={{ gap: spacing.xs }}>
				<Eyebrow>
					{fmt(copy.nextUp, {
						position: rotation.nextIndex + 1,
						total: rotation.routineIds.length,
					})}
				</Eyebrow>
				<AppText variant="heading" accessibilityRole="header">
					{next.name}
				</AppText>
			</View>
			{top ? (
				<View style={{ gap: 2 }}>
					<AppText variant="caption">
						{top.suggested ? copy.suggestedTopSet : copy.plannedTopSet}
					</AppText>
					<AppText variant="body" style={{ fontWeight: "600" }}>
						{`${top.exerciseName} · ${formatTopSet(top, locale, copy.repCount)}`}
					</AppText>
				</View>
			) : null}
			<View
				style={{
					flexDirection: large ? "column" : "row",
					alignItems: large ? "stretch" : "center",
					gap: spacing.sm,
				}}
			>
				<PrimaryButton
					label={copy.start}
					accessibilityLabel={fmt(copy.startFor, { name: next.name })}
					onPress={() => void play()}
					loading={pending}
					disabled={pending || busy}
					style={large ? undefined : { flex: 1 }}
					testID="next-up-start"
				/>
				<TextAction
					label={copy.skip}
					onPress={() => void skip()}
					disabled={pending || busy}
				/>
			</View>
		</Card>
	);
}
