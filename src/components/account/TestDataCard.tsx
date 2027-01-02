import { useAuth } from "@clerk/react";
import { api } from "@convex/_generated/api";
import { convexErrorMessage } from "@foundry/core";
import { useConvexConnectionState, useMutation, useQuery } from "convex/react";
import { format } from "date-fns";
import { useRef, useState } from "react";
import { Button } from "#/components/ui/button";
import { useConfirm } from "#/components/ui/confirm-dialog";
import { useToast } from "#/components/ui/toast";
import { useMessages } from "#/lib/i18n";

type Mode = "load" | "clear";

/**
 * The Settings "Test data" section (docs/contracts/test-data.md). Shown only
 * to accounts on TEST_DATA_EMAILS; Load and Clear touch only test data.
 */
export function TestDataCard() {
	const { userId } = useAuth();
	const status = useQuery(api.testData.availability, {});
	const load = useMutation(api.testData.load);
	const clear = useMutation(api.testData.clear);
	const online = useConvexConnectionState().isWebSocketConnected;
	const { testData: c, errors } = useMessages();
	const confirm = useConfirm();
	const toast = useToast();
	const pending = useRef(false);
	const [busy, setBusy] = useState<Mode | null>(null);
	async function run(mode: Mode) {
		if (pending.current || !userId || !online || !status?.available) return;
		pending.current = true;
		try {
			if (
				!(await confirm({
					title: mode === "load" ? c.loadConfirmTitle : c.clearConfirmTitle,
					description: mode === "load" ? c.loadConfirmBody : c.clearConfirmBody,
					confirmLabel: mode === "load" ? c.loadConfirm : c.clearConfirm,
					cancelLabel: c.cancel,
					destructive: true,
				}))
			)
				return;
			setBusy(mode);
			if (mode === "load")
				await load({
					today: format(new Date(), "yyyy-MM-dd"),
					expectedSubject: userId,
				});
			else await clear({ expectedSubject: userId });
			// Web reads personal data reactively from Convex and has no durable food cache.
			toast.success(mode === "load" ? c.loaded : c.cleared);
		} catch (error) {
			toast.error(convexErrorMessage(error, errors, c.failed));
		} finally {
			pending.current = false;
			setBusy(null);
		}
	}
	if (!status?.available) return null;
	return (
		<section
			className="rounded-xl border border-border bg-surface p-4 sm:p-5"
			aria-label={c.title}
		>
			<h2 className="text-sm font-semibold text-text mb-1">{c.title}</h2>
			<p className="text-xs text-text-muted mb-4">{c.description}</p>
			{!online ? (
				<p role="status" className="text-xs text-text-muted mb-3">
					{c.offline}
				</p>
			) : null}
			<div className="flex flex-wrap gap-2">
				<Button
					disabled={!!busy || !online}
					loading={busy === "load"}
					onClick={() => void run("load")}
				>
					{c.load}
				</Button>
				<Button
					variant="destructive"
					disabled={!!busy || !online}
					loading={busy === "clear"}
					onClick={() => void run("clear")}
				>
					{c.clear}
				</Button>
			</div>
		</section>
	);
}
