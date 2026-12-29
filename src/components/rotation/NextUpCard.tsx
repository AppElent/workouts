import { api } from "@convex/_generated/api";
import { useConvexConnectionState, useMutation, useQuery } from "convex/react";
import { Play } from "lucide-react";
import { useRef, useState } from "react";
import { useStartRoutine } from "#/components/routines/useStartRoutine";
import { useToast } from "#/components/ui/toast";
import { useConvexErrorMessage } from "#/lib/convexError";
import { fmt, useI18n } from "#/lib/i18n";
import { formatTopSet } from "./rotationFormat";

/** A Skip within this long of the last one settling is a double tap. */
const SKIP_REPEAT_MS = 800;

/**
 * Next up (APP-2210, the phone's card from APP-1224): the rotation's next
 * routine with its top set, Start and Skip. Home and Train show it only with
 * a rotation and while no session is active, or might be.
 */
export function NextUpCard() {
	const { locale, messages } = useI18n();
	const copy = messages.rotation;
	const rotation = useQuery(api.rotation.get, {});
	const active = useQuery(api.workoutSessions.getActive);
	const online = useConvexConnectionState().isWebSocketConnected;
	const { start, starting } = useStartRoutine();
	const skipRotation = useMutation(api.rotation.skip);
	const toast = useToast();
	const errorMessage = useConvexErrorMessage();
	const skipping = useRef(false);
	/** When the last skip settled: a second click right after it is the same intent. */
	const settledAt = useRef(0);
	const [busy, setBusy] = useState(false);
	const next = rotation?.next;
	if (!rotation || !next || active !== null) return null;

	async function skip() {
		const next = rotation?.next;
		if (
			!rotation ||
			!next ||
			skipping.current ||
			Date.now() - settledAt.current < SKIP_REPEAT_MS
		)
			return;
		skipping.current = true;
		setBusy(true);
		try {
			// The routine too: a card still showing one deleted elsewhere skips nothing.
			await skipRotation({
				fromIndex: rotation.nextIndex,
				routineId: next.routineId,
			});
			// Only a skip that went through holds off the next click.
			settledAt.current = Date.now();
		} catch (error) {
			toast.error(copy.skipFailed, errorMessage(error, copy.tryAgain));
		} finally {
			skipping.current = false;
			setBusy(false);
		}
	}

	const top = next.topSet;
	return (
		<section
			aria-labelledby="next-up-name"
			className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
		>
			<div>
				<p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
					{fmt(copy.nextUp, {
						position: rotation.nextIndex + 1,
						total: rotation.routineIds.length,
					})}
				</p>
				<h2
					id="next-up-name"
					className="mt-0.5 truncate text-lg font-bold text-text"
				>
					{next.name}
				</h2>
			</div>
			{top && (
				<div>
					<p className="text-xs text-text-muted">
						{top.suggested ? copy.suggestedTopSet : copy.plannedTopSet}
					</p>
					<p className="text-[15px] font-semibold text-text">
						{`${top.exerciseName} · ${formatTopSet(top, locale, copy)}`}
					</p>
				</div>
			)}
			<div className="flex flex-wrap items-center gap-2">
				<button
					type="button"
					onClick={() => void start(next.routineId)}
					// Starting needs the server, as on the phone; offline it would queue.
					disabled={starting || busy || !online}
					aria-label={fmt(copy.startFor, { name: next.name })}
					className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-accent-fill px-5 text-sm font-bold text-on-accent transition-colors hover:bg-accent-pressed disabled:bg-disabled-fill disabled:text-on-disabled sm:flex-none"
				>
					<Play size={16} aria-hidden="true" />
					{copy.start}
				</button>
				<button
					type="button"
					onClick={() => void skip()}
					disabled={starting || busy || !online}
					aria-label={fmt(copy.skipFor, { name: next.name })}
					className="inline-flex h-11 items-center rounded-full px-4 text-sm font-semibold text-accent-ink transition-colors hover:bg-surface-2 disabled:text-on-disabled"
				>
					{copy.skip}
				</button>
			</div>
		</section>
	);
}
