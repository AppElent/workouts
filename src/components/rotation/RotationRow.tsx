import { api } from "@convex/_generated/api";
import { plural } from "@foundry/core";
import { useQuery } from "convex/react";
import { ChevronRight, Repeat } from "lucide-react";
import { useState } from "react";
import { useI18n } from "#/lib/i18n";
import { RotationEditorModal } from "./RotationEditorModal";

/**
 * The Rotation row under Train's routines (APP-2210): "3 routines ›", or
 * "Train your routines in order · Set up ›" without a rotation. It opens the
 * rotation editor.
 */
export function RotationRow() {
	const { locale, messages } = useI18n();
	const copy = messages.rotation;
	const rotation = useQuery(api.rotation.get, {});
	const [open, setOpen] = useState(false);
	if (rotation === undefined) return null;
	return (
		<li className="py-1">
			<button
				type="button"
				onClick={() => setOpen(true)}
				className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-1 py-1.5 text-left transition-colors hover:bg-surface-2"
			>
				<Repeat size={16} aria-hidden="true" className="text-text-muted" />
				<span className="min-w-0 flex-1">
					<span className="block text-[15px] font-medium text-text">
						{copy.row}
					</span>
					{!rotation && (
						<span className="block text-xs text-text-muted">
							{copy.rowEmpty}
						</span>
					)}
				</span>
				<span className="text-[13px] text-text-muted">
					{rotation
						? plural(locale, rotation.routineIds.length, copy.rowCount)
						: copy.setUp}
				</span>
				<ChevronRight
					size={16}
					aria-hidden="true"
					className="text-text-faint"
				/>
			</button>
			<RotationEditorModal open={open} onClose={() => setOpen(false)} />
		</li>
	);
}
