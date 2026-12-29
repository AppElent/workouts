import { api } from "@convex/_generated/api";
import type { Doc, Id } from "@convex/_generated/dataModel";
import { RX_SCALED, type RxScaled, WOD_NOTES_LENGTH } from "@foundry/core";
import { useMutation } from "convex/react";
import { useState } from "react";
import {
	useWodScoreDraft,
	WodScoreFields,
} from "#/components/wods/WodScoreFields";
import { useConvexErrorMessage } from "#/lib/convexError";
import { useMessages } from "#/lib/i18n";
import { type WodScoreError, wodScoreFromForm } from "#/lib/wodScore";

interface Props {
	wodId: Id<"wods">;
	type: Doc<"wods">["type"];
	sessionId?: Id<"workoutSessions">;
	onLogged?: () => void;
}

export function LogWodResultForm({ wodId, type, sessionId, onLogged }: Props) {
	const log = useMutation(api.wodResults.log);
	const t = useMessages().wods;

	const [rxScaled, setRxScaled] = useState<RxScaled>("rx");
	const score = useWodScoreDraft();
	const errorMessage = useConvexErrorMessage();
	const [notes, setNotes] = useState("");
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [scoreError, setScoreError] = useState<WodScoreError | null>(null);

	async function handleSubmit(e: React.FormEvent) {
		e.preventDefault();
		const built = wodScoreFromForm(type, score.fields);
		if (!built.ok) {
			setScoreError(built.error);
			setError(null);
			return;
		}
		setSaving(true);
		setError(null);
		setScoreError(null);
		try {
			await log({
				wodId,
				sessionId,
				rxScaled,
				notes: notes.trim() || undefined,
				...built.score,
			});
			setNotes("");
			onLogged?.();
		} catch (err) {
			setError(errorMessage(err, t.logResult.failed));
		} finally {
			setSaving(false);
		}
	}

	return (
		<form
			onSubmit={(e) => void handleSubmit(e)}
			className="rounded-xl bg-surface border border-border p-5 flex flex-col gap-3"
		>
			<h2 className="text-sm font-semibold text-text">{t.logResult.title}</h2>

			<WodScoreFields type={type} draft={score.draft} onChange={score.update} />

			<div className="flex gap-2">
				{RX_SCALED.map((v) => (
					<button
						key={v}
						type="button"
						onClick={() => setRxScaled(v)}
						className={[
							"flex-1 h-9 rounded-lg text-xs font-medium uppercase transition-all",
							rxScaled === v
								? "bg-accent-dim text-accent-ink border border-accent-ink/50"
								: "bg-surface-2 text-text-muted border border-border hover:text-text",
						].join(" ")}
					>
						{t.rxScaled[v]}
					</button>
				))}
			</div>

			<textarea
				placeholder={t.logResult.notes}
				value={notes}
				onChange={(e) => setNotes(e.target.value)}
				maxLength={WOD_NOTES_LENGTH}
				rows={2}
				className="rounded-md border border-border bg-surface-2 px-3 py-2 text-sm text-text placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-accent-ink"
			/>

			<button
				type="submit"
				disabled={saving}
				className="w-full h-11 rounded-full bg-accent-fill text-on-accent text-sm font-bold disabled:bg-disabled-fill disabled:text-on-disabled hover:bg-accent-pressed transition-colors"
			>
				{t.logResult.submit}
			</button>
			{(scoreError || error) && (
				<p className="text-sm text-danger">
					{scoreError ? t.scoreErrors[scoreError] : error}
				</p>
			)}
		</form>
	);
}
