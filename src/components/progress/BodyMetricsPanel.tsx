import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import {
	deviceUtcOffsetMinutes,
	LOAD_UNITS,
	type LoadUnit,
} from "@foundry/core";
import { useMutation, useQuery } from "convex/react";
import { ChevronDown, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import {
	CartesianGrid,
	Line,
	LineChart,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";
import { useToast } from "#/components/ui/toast";
import { useConvexErrorMessage } from "#/lib/convexError";
import { fmt, useI18n } from "#/lib/i18n";
import { formatShortDate } from "#/lib/i18n/format";

export function BodyMetricsPanel() {
	// One offset per mount: the manual-over-Health rule compares local days.
	const [utcOffsetMinutes] = useState(() => deviceUtcOffsetMinutes());
	const weights = useQuery(api.bodyMetrics.weights, { utcOffsetMinutes }) ?? [];
	const latestBodyFat = useQuery(api.bodyMetrics.latestBodyFat, {});
	const latestWeight = weights[0];
	const latest = useQuery(api.bodyMetrics.latest, { utcOffsetMinutes });
	const [cursors, setCursors] = useState<string[]>([]);
	const history = useQuery(api.bodyMetrics.history, {
		utcOffsetMinutes,
		cursor: cursors[cursors.length - 1] ?? null,
	});
	const older = () => {
		if (history && !history.isDone)
			setCursors([...cursors, history.continueCursor]);
	};
	const newer = () => setCursors(cursors.slice(0, -1));
	const addEntry = useMutation(api.bodyMetrics.add);
	const removeEntry = useMutation(api.bodyMetrics.remove);
	const errorMessage = useConvexErrorMessage();
	const toast = useToast();
	const { locale, messages } = useI18n();
	const t = messages.progress.body;

	const [unit, setUnit] = useState<LoadUnit>("kg");
	const [weight, setWeight] = useState("");
	const [bodyFat, setBodyFat] = useState("");
	const [showMore, setShowMore] = useState(false);
	const [chest, setChest] = useState("");
	const [waist, setWaist] = useState("");
	const [arms, setArms] = useState("");
	const [thighs, setThighs] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);

	async function handleRemove(id: Id<"bodyMetrics">) {
		try {
			await removeEntry({ id });
		} catch (e) {
			toast.error(t.deleteFailed, errorMessage(e, t.tryAgain));
		}
	}

	function num(s: string): number | undefined {
		const n = Number.parseFloat(s);
		return Number.isFinite(n) ? n : undefined;
	}

	async function handleSave() {
		setError(null);
		const measurements = {
			chest: num(chest),
			waist: num(waist),
			arms: num(arms),
			thighs: num(thighs),
		};
		const hasMeasurements = Object.values(measurements).some(
			(v) => v !== undefined,
		);
		const w = num(weight);
		const bf = num(bodyFat);
		if (w === undefined && bf === undefined && !hasMeasurements) {
			setError(t.needOne);
			return;
		}
		setSaving(true);
		try {
			await addEntry({
				unit,
				weight: w,
				bodyFatPct: bf,
				measurements: hasMeasurements ? measurements : undefined,
			});
			setCursors([]);
			setWeight("");
			setBodyFat("");
			setChest("");
			setWaist("");
			setArms("");
			setThighs("");
			setShowMore(false);
		} catch (e) {
			setError(errorMessage(e, t.saveFailed));
		} finally {
			setSaving(false);
		}
	}

	const chartData = [...weights]
		.sort((a, b) => a.date - b.date)
		.map((e) => ({
			date: formatShortDate(locale, e.date),
			weight: e.weight,
		}));

	const inputCls =
		"h-11 w-full rounded-lg border border-border bg-surface-2 px-3 text-sm text-text focus:outline-none focus:ring-1 focus:ring-accent-ink";
	const labelCls =
		"text-micro uppercase tracking-wide text-text-muted mb-1 block";

	return (
		<div className="flex flex-col gap-6">
			{latest && (
				<div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
					<StatCard
						label={t.weight}
						value={latestWeight ? `${latestWeight.weight}` : "—"}
						unit={latestWeight ? latestWeight.unit : ""}
					/>
					<StatCard
						label={t.bodyFat}
						value={latestBodyFat != null ? String(latestBodyFat) : "—"}
						unit={latestBodyFat != null ? "%" : ""}
					/>
					<StatCard
						label={t.waist}
						value={
							latest.measurements?.waist ? `${latest.measurements.waist}` : "—"
						}
						unit={latest.measurements?.waist ? "cm" : ""}
					/>
					<StatCard
						label={t.logged}
						value={formatShortDate(locale, latest.date)}
						unit=""
					/>
				</div>
			)}

			<div className="rounded-xl bg-surface border border-border p-4 sm:p-5">
				<h2 className="text-sm font-semibold text-text mb-4">{t.logTitle}</h2>
				<div className="grid grid-cols-2 gap-3">
					<div className="col-span-2 sm:col-span-1">
						<span className={labelCls}>{t.weight}</span>
						<div className="flex gap-2">
							<input
								type="number"
								inputMode="decimal"
								min="0"
								step="0.1"
								value={weight}
								onChange={(e) => setWeight(e.target.value)}
								placeholder="0"
								className={inputCls}
							/>
							<button
								type="button"
								onClick={() =>
									setUnit(
										(u) =>
											LOAD_UNITS[
												(LOAD_UNITS.indexOf(u) + 1) % LOAD_UNITS.length
											],
									)
								}
								aria-label={fmt(t.switchUnit, { unit })}
								className="h-11 px-3 shrink-0 rounded-lg border border-border bg-surface-2 text-sm font-semibold text-accent-ink"
							>
								{unit}
							</button>
						</div>
					</div>
					<div className="col-span-2 sm:col-span-1">
						<span className={labelCls}>{t.bodyFatPercent}</span>
						<input
							type="number"
							inputMode="decimal"
							min="0"
							step="0.1"
							value={bodyFat}
							onChange={(e) => setBodyFat(e.target.value)}
							placeholder={t.optional}
							className={inputCls}
						/>
					</div>
				</div>

				<button
					type="button"
					onClick={() => setShowMore((s) => !s)}
					className="mt-3 flex items-center gap-1 text-xs text-text-muted hover:text-text transition-colors"
				>
					<ChevronDown
						size={14}
						className={`transition-transform ${showMore ? "rotate-180" : ""}`}
					/>
					{t.circumference}
				</button>

				{showMore && (
					<div className="grid grid-cols-2 gap-3 mt-3">
						{(
							[
								["chest", t.chest, chest, setChest],
								["waist", t.waist, waist, setWaist],
								["arms", t.arms, arms, setArms],
								["thighs", t.thighs, thighs, setThighs],
							] as const
						).map(([key, label, val, setter]) => (
							<div key={key}>
								<span className={labelCls}>{label}</span>
								<input
									type="number"
									inputMode="decimal"
									min="0"
									step="0.1"
									value={val}
									onChange={(e) => setter(e.target.value)}
									placeholder="cm"
									className={inputCls}
								/>
							</div>
						))}
					</div>
				)}

				{error && <p className="text-xs text-danger mt-3">{error}</p>}

				<button
					type="button"
					onClick={() => void handleSave()}
					disabled={saving}
					className="mt-4 w-full h-12 rounded-full bg-accent-fill text-on-accent text-body font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:bg-disabled-fill disabled:text-on-disabled"
				>
					<Plus size={18} />
					{saving ? t.saving : t.save}
				</button>
			</div>

			<div className="rounded-xl bg-surface border border-border p-5">
				<h2 className="text-sm font-semibold text-text mb-4">{t.trendTitle}</h2>
				{chartData.length > 1 ? (
					<ResponsiveContainer width="100%" height={220}>
						<LineChart data={chartData}>
							<CartesianGrid strokeDasharray="3 3" stroke="var(--separator)" />
							<XAxis
								dataKey="date"
								tick={{ fill: "var(--text-muted)", fontSize: 11 }}
								axisLine={false}
								tickLine={false}
							/>
							<YAxis
								tick={{ fill: "var(--text-muted)", fontSize: 11 }}
								axisLine={false}
								tickLine={false}
								width={40}
								domain={["dataMin - 1", "dataMax + 1"]}
							/>
							<Tooltip
								contentStyle={{
									background: "var(--surface)",
									border: "1px solid var(--border-strong)",
									borderRadius: 8,
									color: "var(--text)",
									fontSize: 12,
								}}
							/>
							<Line
								type="monotone"
								dataKey="weight"
								stroke="var(--accent-ink)"
								strokeWidth={2}
								dot={{ fill: "var(--accent-ink)", r: 3, strokeWidth: 0 }}
								activeDot={{ r: 6, fill: "var(--accent-ink)" }}
							/>
						</LineChart>
					</ResponsiveContainer>
				) : (
					<p className="text-sm text-text-muted py-8 text-center">
						{t.trendEmpty}
					</p>
				)}
			</div>

			{history?.page.length || cursors.length > 0 ? (
				<div className="rounded-xl bg-surface border border-border p-5">
					<h2 className="text-sm font-semibold text-text mb-3">
						{t.historyTitle}
					</h2>
					<div className="flex flex-col divide-y divide-border">
						{history?.page.map((e) => (
							<div
								key={e._id}
								className="py-2.5 flex items-center justify-between gap-3"
							>
								<div className="min-w-0">
									<p className="text-sm text-text">
										{e.weight !== undefined && (
											<span className="font-semibold">
												{e.weight} {e.unit}
											</span>
										)}
										{e.bodyFatPct !== undefined && (
											<span className="text-text-muted">
												{e.weight !== undefined ? " · " : ""}
												{fmt(t.bodyFatShort, { value: e.bodyFatPct })}
											</span>
										)}
										{e.measurements?.waist !== undefined && (
											<span className="text-text-muted">
												{" · "}
												{fmt(t.waistShort, { value: e.measurements.waist })}
											</span>
										)}
									</p>
									<p className="text-xs text-text-muted mt-0.5">
										{new Intl.DateTimeFormat(locale, {
											weekday: "short",
											month: "short",
											day: "numeric",
											hour: "numeric",
											minute: "2-digit",
										}).format(new Date(e.date))}
										{e.source === "appleHealth" && ` · ${t.sourceAppleHealth}`}
										{e.weightNotCounted && ` · ${t.weightNotCounted}`}
									</p>
								</div>
								<button
									type="button"
									onClick={() => void handleRemove(e._id)}
									aria-label={t.deleteEntry}
									className="p-2 text-text-muted hover:text-danger transition-colors shrink-0"
								>
									<Trash2 size={15} />
								</button>
							</div>
						))}
					</div>
					<div className="flex justify-between gap-3">
						{cursors.length > 0 && (
							<button className="p-3 text-accent" type="button" onClick={newer}>
								{t.newer}
							</button>
						)}
						{history && !history.isDone && (
							<button
								className="ml-auto p-3 text-accent"
								type="button"
								onClick={older}
							>
								{t.older}
							</button>
						)}
					</div>
				</div>
			) : null}
		</div>
	);
}

function StatCard({
	label,
	value,
	unit,
}: {
	label: string;
	value: string;
	unit: string;
}) {
	return (
		<div className="rounded-xl bg-surface border border-border p-3">
			<p className="text-micro tracking-widest text-text-muted uppercase mb-1">
				{label}
			</p>
			<p className="text-lg font-bold text-text tabular-nums">
				{value}
				{unit && <span className="text-xs text-text-muted ml-0.5">{unit}</span>}
			</p>
		</div>
	);
}
