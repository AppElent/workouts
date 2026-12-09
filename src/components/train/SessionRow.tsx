import type { api } from "@convex/_generated/api";
import { Link } from "@tanstack/react-router";
import type { FunctionReturnType } from "convex/server";
import { ChevronRight } from "lucide-react";
import { useI18n } from "#/lib/i18n";
import { formatVolume, sessionMeta, sessionName } from "./sessionFormat";

export type SessionSummary = FunctionReturnType<
	typeof api.workoutSessions.listRecentFinished
>[number];

/** A finished session on Home and in History: name, meta, volume; opens it. */
export function SessionRow({ session }: { session: SessionSummary }) {
	const { locale, messages } = useI18n();
	const t = messages.train.summary;
	return (
		<Link
			to="/log/$sessionId"
			params={{ sessionId: session._id }}
			className="flex items-center gap-3 rounded-lg px-2 -mx-2 py-3 transition-colors hover:bg-surface-2 focus-visible:bg-surface-2 outline-none"
		>
			<div className="min-w-0 flex-1">
				<p className="truncate text-sm font-semibold text-text">
					{sessionName(locale, t, session)}
				</p>
				<p className="mt-0.5 truncate text-xs text-text-muted">
					{sessionMeta(locale, t, session)}
				</p>
			</div>
			<span className="shrink-0 text-sm font-semibold tabular-nums text-text">
				{formatVolume(locale, session.volumeKg)}
			</span>
			<ChevronRight
				size={16}
				aria-hidden="true"
				className="shrink-0 text-text-faint"
			/>
		</Link>
	);
}
