import { useMutation } from "convex/react";
import { useRef, useState } from "react";
import { api, type Id } from "../../convex/api";
import { useI18n } from "../../i18n";
import { useConfirm } from "../../ui/confirm-dialog";
import { useToast } from "../../ui/toast";
import { useWriteFailureMessage } from "../../ui/use-screen-write";
import type { useTrainingData } from "./use-training-data";

/** Only what starting needs, so a caller need not load the routine library. */
type StartData = Pick<ReturnType<typeof useTrainingData>, "active" | "online">;

export function useStartStrengthSession(data: StartData) {
	const errorMessage = useWriteFailureMessage();
	const create = useMutation(api.workoutSessions.create);
	const startRoutine = useMutation(api.routines.startSession);
	const confirm = useConfirm();
	const toast = useToast();
	const {
		t: { training: copy },
	} = useI18n();
	const locked = useRef(false);
	const [pending, setPending] = useState(false);
	async function start(input: { routineId?: Id<"routines">; name?: string }) {
		if (locked.current) return null;
		locked.current = true;
		setPending(true);
		try {
			if (data.active instanceof Error || data.active === undefined) {
				toast.error(copy.unknownActive);
				return null;
			}
			if (data.active) {
				return (await confirm({
					title: copy.activeTitle,
					message: copy.activeMessage,
					confirmLabel: copy.resume,
					cancelLabel: copy.cancel,
				}))
					? data.active._id
					: null;
			}
			if (!data.online) {
				toast.error(copy.onlineRequired);
				return null;
			}
			return input.routineId
				? await startRoutine({ routineId: input.routineId })
				: await create({ name: input.name?.trim() || undefined });
		} catch (error) {
			toast.error(errorMessage(error, copy.startError));
			return null;
		} finally {
			locked.current = false;
			setPending(false);
		}
	}
	return { start, pending };
}
