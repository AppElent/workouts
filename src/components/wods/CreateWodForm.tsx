import { api } from "@convex/_generated/api";
import {
	WOD_TIMING_FIELD,
	WOD_TYPES,
	type WodType,
	wodTimingFromMinutes,
} from "@foundry/core";
import { useMutation } from "convex/react";
import { Plus, X } from "lucide-react";
import { useState } from "react";
import { useToast } from "#/components/ui/toast";
import { useConvexErrorMessage } from "#/lib/convexError";
import { useMessages } from "#/lib/i18n";

interface MovementDraft {
	id: string;
	name: string;
	reps: string;
	weight: string;
}

function newMovement(): MovementDraft {
	return { id: crypto.randomUUID(), name: "", reps: "", weight: "" };
}

export function CreateWodForm() {
	const createWod = useMutation(api.wods.create);
	const wodCopy = useMessages().wods;
	const t = wodCopy.create;
	const toast = useToast();
	const errorMessage = useConvexErrorMessage();
	const [saving, setSaving] = useState(false);

	const [name, setName] = useState("");
	const [type, setType] = useState<WodType>("forTime");
	const [repScheme, setRepScheme] = useState("");
	const [minutes, setMinutes] = useState("");
	const [description, setDescription] = useState("");
	const [movements, setMovements] = useState<MovementDraft[]>([newMovement()]);

	function updateMovement(id: string, patch: Partial<MovementDraft>) {
		setMovements((prev) =>
			prev.map((m) => (m.id === id ? { ...m, ...patch } : m)),
		);
	}
	function addMovement() {
		setMovements((prev) => [...prev, newMovement()]);
	}
	function removeMovement(id: string) {
		setMovements((prev) => prev.filter((m) => m.id !== id));
	}

	async function handleSubmit(e: React.FormEvent) {
		e.preventDefault();
		const cleanMovements = movements
			.filter((m) => m.name.trim())
			.map((m) => ({
				name: m.name.trim(),
				reps: m.reps ? Number(m.reps) : undefined,
				weight: m.weight ? Number(m.weight) : undefined,
				unit: m.weight ? ("kg" as const) : undefined,
			}));
		if (saving || !name.trim() || cleanMovements.length === 0) return;
		setSaving(true);
		try {
			await createWod({
				name: name.trim(),
				type,
				repScheme: repScheme.trim() || undefined,
				description: description.trim() || undefined,
				...wodTimingFromMinutes(type, minutes ? Number(minutes) : undefined),
				movements: cleanMovements,
			});
		} catch (error) {
			toast.error(t.failed, errorMessage(error, t.failedHint));
			return;
		} finally {
			setSaving(false);
		}
		setName("");
		setType("forTime");
		setRepScheme("");
		setMinutes("");
		setDescription("");
		setMovements([newMovement()]);
	}

	const timingField = WOD_TIMING_FIELD[type];
	const inputCls =
		"h-9 rounded-md border border-border bg-surface-2 px-3 text-sm text-text placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-accent-ink";

	return (
		<form
			onSubmit={(e) => void handleSubmit(e)}
			className="rounded-xl bg-surface border border-border p-5 flex flex-col gap-4"
		>
			<h2 className="text-sm font-semibold text-text">{t.title}</h2>

			<input
				type="text"
				placeholder={t.name}
				aria-label={t.name}
				value={name}
				onChange={(e) => setName(e.target.value)}
				className={inputCls}
				required
			/>

			<div className="flex gap-2">
				{WOD_TYPES.map((t) => (
					<button
						key={t}
						type="button"
						onClick={() => setType(t)}
						className={[
							"flex-1 h-9 rounded-lg text-xs font-medium transition-all",
							type === t
								? "bg-accent-dim text-accent-ink border border-accent-ink/50"
								: "bg-surface-2 text-text-muted border border-border hover:text-text",
						].join(" ")}
					>
						{wodCopy.type[t]}
					</button>
				))}
			</div>

			<div className="flex gap-2">
				<input
					type="text"
					placeholder={t.repScheme}
					aria-label={t.repScheme}
					value={repScheme}
					onChange={(e) => setRepScheme(e.target.value)}
					className={`${inputCls} flex-1`}
				/>
				{timingField && (
					<input
						type="number"
						min="0"
						placeholder={wodCopy.timingMinutes[timingField]}
						value={minutes}
						onChange={(e) => setMinutes(e.target.value)}
						className={`${inputCls} w-36`}
					/>
				)}
			</div>

			<textarea
				placeholder={t.description}
				aria-label={t.description}
				value={description}
				onChange={(e) => setDescription(e.target.value)}
				rows={2}
				className="rounded-md border border-border bg-surface-2 px-3 py-2 text-sm text-text placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-accent-ink"
			/>

			<div className="flex flex-col gap-2">
				{movements.map((m) => (
					<div key={m.id} className="flex gap-2 items-center">
						<input
							type="text"
							placeholder={t.movement}
							aria-label={t.movement}
							value={m.name}
							onChange={(e) => updateMovement(m.id, { name: e.target.value })}
							className={`${inputCls} flex-1`}
						/>
						<input
							type="number"
							placeholder={t.reps}
							aria-label={t.reps}
							value={m.reps}
							onChange={(e) => updateMovement(m.id, { reps: e.target.value })}
							className={`${inputCls} w-20`}
						/>
						<input
							type="number"
							placeholder={t.weight}
							aria-label={t.weight}
							value={m.weight}
							onChange={(e) => updateMovement(m.id, { weight: e.target.value })}
							className={`${inputCls} w-20`}
						/>
						<button
							type="button"
							onClick={() => removeMovement(m.id)}
							className="p-1 text-text-muted hover:text-danger transition-colors"
							aria-label={t.removeMovement}
						>
							<X size={14} />
						</button>
					</div>
				))}
				<button
					type="button"
					onClick={addMovement}
					className="flex items-center gap-2 text-sm text-accent-ink hover:underline focus-visible:underline self-start"
				>
					<Plus size={14} />
					{t.addMovement}
				</button>
			</div>

			<div className="flex justify-end">
				<button
					type="submit"
					disabled={saving || !name.trim()}
					className="px-5 py-2 rounded-full bg-accent-fill text-on-accent text-sm font-bold disabled:bg-disabled-fill disabled:text-on-disabled hover:bg-accent-pressed transition-colors"
				>
					{t.submit}
				</button>
			</div>
		</form>
	);
}
