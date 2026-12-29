import { api } from "@convex/_generated/api";
import {
	deviceUtcOffsetMinutes,
	type GoalRate,
	type IsoDate,
	plural,
} from "@foundry/core";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { TriangleAlert } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import { Button } from "#/components/ui/button";
import { useToast } from "#/components/ui/toast";
import { useConvexErrorMessage } from "#/lib/convexError";
import { fmt, type Messages, useI18n } from "#/lib/i18n";
import { useToday } from "#/lib/useToday";

type Copy = Messages["checkIn"];

const RATES = [
	["lose05", -0.5],
	["lose025", -0.25],
	["maintain", 0],
	["gain025", 0.25],
] as const satisfies readonly (readonly [string, GoalRate])[];
type RateKey = (typeof RATES)[number][0];

/** A plausible adult body weight; the server keeps its own wider limits. */
const MIN_KG = 20;
const MAX_KG = 400;

/** "ma 4 jan." / "Mon, 4 Jan". */
function shortDate(date: IsoDate, locale: string) {
	return new Date(`${date}T00:00:00`).toLocaleDateString(locale, {
		weekday: "short",
		day: "numeric",
		month: "short",
	});
}

function trendText(weeklyChangeKg: number, locale: string, copy: Copy) {
	const value = Math.abs(weeklyChangeKg).toLocaleString(locale, {
		minimumFractionDigits: 1,
		maximumFractionDigits: 1,
	});
	if (value === (0).toLocaleString(locale, { minimumFractionDigits: 1 }))
		return copy.trendSame;
	return fmt(weeklyChangeKg < 0 ? copy.trendDown : copy.trendUp, { value });
}

function missingText(
	missing: { completeDays: number; weighIns: number },
	locale: string,
	copy: Copy,
) {
	const parts = [
		missing.completeDays > 0
			? plural(locale, missing.completeDays, copy.moreDays)
			: null,
		missing.weighIns > 0
			? plural(locale, missing.weighIns, copy.moreWeighIns)
			: null,
	].filter((part): part is string => part !== null);
	return parts.length === 2
		? fmt(copy.and, { first: parts[0], second: parts[1] })
		: (parts[0] ?? "");
}

/**
 * The weekly check-in on the dashboard (APP-2238): the same week, gaps,
 * proposal and decisions as the app's weekly review, from the same query, so
 * a decision on either surface shows on the other. `designs/nutrition/check-in_final.md`.
 */
export function WeeklyCheckIn() {
	const { messages } = useI18n();
	const copy = messages.checkIn;
	const today = useToday();
	// Read with today, so travel or a clock change moves both together.
	const utcOffsetMinutes = deviceUtcOffsetMinutes();
	const checkIn = useQuery(api.energyBalance.checkIn, {
		today,
		utcOffsetMinutes,
	});
	return (
		<section
			aria-labelledby="check-in-title"
			data-testid="check-in"
			className="mb-6 rounded-xl bg-surface border border-border p-5 flex flex-col gap-4"
		>
			<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
				<h2
					id="check-in-title"
					className="text-xs font-semibold uppercase tracking-wide text-text-muted"
				>
					{copy.title}
				</h2>
				<p className="text-xs text-text-muted">{copy.window}</p>
			</div>
			{checkIn === undefined ? (
				<div aria-busy="true" className="flex flex-col gap-3">
					<span className="sr-only">{copy.loading}</span>
					<div className="h-6 w-40 animate-pulse rounded bg-surface-2" />
					<div className="h-10 animate-pulse rounded-lg bg-surface-2" />
				</div>
			) : checkIn.estimate.status === "ready" ? (
				<Ready
					checkIn={checkIn}
					estimate={checkIn.estimate}
					today={today}
					utcOffsetMinutes={utcOffsetMinutes}
				/>
			) : checkIn.estimate.status === "unsteady" ? (
				<div>
					<p className="font-bold text-text">{copy.unsteadyTitle}</p>
					<p className="text-sm text-text-muted">{copy.unsteadyBody}</p>
				</div>
			) : (
				<Sparse
					estimate={checkIn.estimate}
					weighedInToday={checkIn.weighedInToday}
				/>
			)}
		</section>
	);
}

type CheckIn = NonNullable<
	ReturnType<typeof useQuery<typeof api.energyBalance.checkIn>>
>;

function Sparse({
	estimate,
	weighedInToday,
}: {
	estimate: Extract<CheckIn["estimate"], { status: "notEnoughData" }>;
	weighedInToday: boolean;
}) {
	const { locale, messages } = useI18n();
	const copy = messages.checkIn;
	return (
		<>
			<div>
				<p className="font-bold text-text">{copy.sparseTitle}</p>
				<p className="text-sm text-text-muted">
					{fmt(copy.sparseBody, {
						missing: missingText(estimate.missing, locale, copy),
					})}
				</p>
			</div>
			<Progress
				label={copy.progressDays}
				count={estimate.completeDays}
				of={estimate.completeDays + estimate.missing.completeDays}
			/>
			<Progress
				label={copy.progressWeighIns}
				count={estimate.weighInDays}
				of={estimate.weighInDays + estimate.missing.weighIns}
			/>
			{estimate.missing.weighIns > 0 && !weighedInToday ? <WeighIn /> : null}
		</>
	);
}

function Ready({
	checkIn,
	estimate,
	today,
	utcOffsetMinutes,
}: {
	checkIn: CheckIn;
	estimate: Extract<CheckIn["estimate"], { status: "ready" }>;
	today: IsoDate;
	utcOffsetMinutes: number;
}) {
	const { locale, messages } = useI18n();
	const copy = messages.checkIn;
	const toast = useToast();
	const errorMessage = useConvexErrorMessage();
	const accept = useMutation(api.energyBalance.accept);
	const setDayCounted = useMutation(api.energyBalance.setDayCounted);
	const rate = useRateChoice(copy);
	const [applying, setApplying] = useState(false);
	const [counting, setCounting] = useState(false);
	const from = shortDate(checkIn.effectiveFrom, locale);
	const kcal = (value: number) => value.toLocaleString(locale);
	const savedRate =
		RATES.find(([, value]) => value === checkIn.goalRate)?.[0] ?? "maintain";
	const selectedRate = rate.chosen ?? savedRate;

	const apply = async () => {
		setApplying(true);
		try {
			await accept({
				today,
				utcOffsetMinutes,
				proposedTarget: estimate.proposedTarget,
			});
		} catch (error) {
			// The estimate moved under the person: the card already shows the new one.
			if (
				error instanceof ConvexError &&
				error.data?.code === "operationConflict"
			)
				toast.error(copy.changed);
			else toast.error(errorMessage(error, copy.applyError));
		} finally {
			setApplying(false);
		}
	};
	const dontCount = async () => {
		setCounting(true);
		try {
			for (const date of estimate.lowDays)
				await setDayCounted({ date, counted: false });
		} catch (error) {
			toast.error(errorMessage(error, copy.countError));
		} finally {
			setCounting(false);
		}
	};

	return (
		<>
			<div>
				<p className="text-xs text-text-muted">{copy.expenditure}</p>
				<p className="text-xl text-text">
					<span className="font-extrabold">{kcal(estimate.expenditure)}</span>{" "}
					<span className="text-xs text-text-muted">{copy.perDay}</span>
				</p>
			</div>
			<div>
				<p className="text-sm text-text">
					{copy.trend}{" "}
					<span className="font-bold">
						{estimate.trendWeight.toLocaleString(locale, {
							minimumFractionDigits: 1,
							maximumFractionDigits: 1,
						})}{" "}
						kg
					</span>
					{" · "}
					{trendText(estimate.weeklyChangeKg, locale, copy)}
				</p>
				<p className="text-xs text-text-muted">
					{fmt(copy.basis, {
						days: plural(locale, estimate.completeDays, copy.days),
						weighIns: plural(locale, estimate.weighInDays, copy.weighIns),
					})}
				</p>
			</div>
			{estimate.lowDays.length > 0 && !checkIn.applied ? (
				<div
					data-testid="check-in-low-days"
					className="flex gap-2 rounded-lg bg-warn-soft p-3"
				>
					<TriangleAlert
						size={14}
						aria-hidden="true"
						className="mt-0.5 shrink-0 text-warn"
					/>
					<div className="flex flex-col items-start gap-1">
						<p className="text-xs text-text">
							{fmt(plural(locale, estimate.lowDays.length, copy.lowDays), {
								dates: estimate.lowDays
									.map((date) => shortDate(date, locale))
									.join(", "),
							})}
						</p>
						<Button
							variant="ghost"
							className="h-7 px-0 text-accent-ink hover:bg-transparent hover:underline"
							loading={counting}
							onClick={() => void dontCount()}
						>
							{copy.dontCount}
						</Button>
						<p className="text-micro text-text-faint">{copy.notCountedNote}</p>
					</div>
				</div>
			) : null}
			{checkIn.applied ? (
				<Proposal
					label={`✓ ${fmt(copy.applied, { date: from })}`}
					// The saved goal: later logging moves the estimate, not the goal.
					value={kcal(checkIn.currentTarget ?? estimate.proposedTarget)}
				/>
			) : (
				<>
					<div className="flex flex-col gap-1.5">
						<fieldset className="flex flex-col gap-1.5">
							<legend className="mb-1.5 text-xs text-text-muted">
								{copy.goalRate}
							</legend>
							<div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
								{RATES.map(([key]) => {
									const selected = key === selectedRate;
									return (
										<label
											key={key}
											className={`cursor-pointer rounded-lg border px-3 py-2 text-center text-sm font-bold transition-colors has-focus-visible:ring-3 has-focus-visible:ring-accent-ink/40 ${
												selected
													? "border-accent bg-accent-fill text-on-accent"
													: "border-border bg-surface text-text hover:bg-surface-2"
											}`}
										>
											<input
												type="radio"
												name="check-in-rate"
												value={key}
												checked={selected}
												aria-label={copy.ratesSpoken[key]}
												onChange={() => void rate.choose(key)}
												className="sr-only"
											/>
											{copy.rates[key]}
										</label>
									);
								})}
							</div>
						</fieldset>
					</div>
					<Proposal
						label={copy.proposal}
						value={kcal(estimate.proposedTarget)}
						highlight
						note={
							checkIn.currentTarget === null
								? undefined
								: fmt(copy.now, { value: kcal(checkIn.currentTarget) })
						}
					/>
					{estimate.floored ? (
						<p className="text-xs text-text-muted">
							{fmt(copy.floored, { value: kcal(estimate.proposedTarget) })}
						</p>
					) : null}
					<div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
						<Button
							data-testid="check-in-apply"
							className="rounded-full px-5"
							loading={applying}
							onClick={() => void apply()}
						>
							{fmt(copy.apply, { date: from })}
						</Button>
						<p className="text-xs text-text-muted">{copy.promise}</p>
					</div>
				</>
			)}
		</>
	);
}

/**
 * Saves the goal per week as the person clicks it. The last choice shows at
 * once and wins: a click while a save runs is saved right after it.
 */
function useRateChoice(copy: Copy) {
	const toast = useToast();
	const errorMessage = useConvexErrorMessage();
	const setGoalRate = useMutation(api.energyBalance.setGoalRate);
	const [chosen, setChosen] = useState<RateKey | null>(null);
	const latest = useRef<RateKey | null>(null);
	const saving = useRef(false);
	const choose = async (key: RateKey) => {
		latest.current = key;
		setChosen(key);
		if (saving.current) return;
		saving.current = true;
		let next = key;
		for (;;) {
			const goalRate = RATES.find(([rateKey]) => rateKey === next)?.[1] ?? 0;
			try {
				await setGoalRate({ goalRate });
			} catch (error) {
				toast.error(errorMessage(error, copy.rateError));
			}
			if (latest.current === next) break;
			next = latest.current ?? next;
		}
		saving.current = false;
		setChosen(null);
	};
	return { chosen, choose };
}

function Proposal({
	label,
	value,
	note,
	highlight = false,
}: {
	label: string;
	value: string;
	note?: string;
	highlight?: boolean;
}) {
	return (
		<div
			data-testid="check-in-proposal"
			className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg bg-surface-2 px-4 py-3"
		>
			<p className="text-sm text-text">{label}</p>
			<p className="text-sm text-text">
				<span
					className={`text-xl font-extrabold ${highlight ? "text-accent-ink" : "text-text"}`}
				>
					{value}
				</span>{" "}
				<span className="text-xs text-text-muted">
					{note ? `kcal · ${note}` : "kcal"}
				</span>
			</p>
		</div>
	);
}

function Progress({
	label,
	count,
	of,
}: {
	label: string;
	count: number;
	of: number;
}) {
	const { locale, messages } = useI18n();
	const text = fmt(messages.checkIn.ofCount, {
		count: count.toLocaleString(locale),
		of: of.toLocaleString(locale),
	});
	return (
		<div className="flex flex-col gap-1">
			<div className="flex justify-between text-xs text-text-muted">
				<span>{label}</span>
				<span>{text}</span>
			</div>
			<div
				role="progressbar"
				aria-label={label}
				aria-valuemin={0}
				aria-valuemax={of}
				aria-valuenow={count}
				aria-valuetext={text}
				className="h-1.5 overflow-hidden rounded-full bg-border"
			>
				<div
					className="h-full bg-accent-fill"
					style={{
						width: `${Math.min(100, (count / Math.max(1, of)) * 100)}%`,
					}}
				/>
			</div>
		</div>
	);
}

function parseWeight(text: string): number | undefined {
	const trimmed = text.trim();
	if (!/^\d+([.,]\d+)?$/.test(trimmed)) return undefined;
	return Number(trimmed.replace(",", "."));
}

/** Today's weight in kg, saved to Body; hidden once today has a weigh-in. */
function WeighIn() {
	const { messages } = useI18n();
	const copy = messages.checkIn;
	const toast = useToast();
	const errorMessage = useConvexErrorMessage();
	const add = useMutation(api.bodyMetrics.add);
	const [text, setText] = useState("");
	const [busy, setBusy] = useState(false);
	const value = parseWeight(text);
	const valid = value !== undefined && value >= MIN_KG && value <= MAX_KG;
	// Said as soon as the text cannot be saved, not only after Save.
	const invalid = text.trim() !== "" && !valid;
	const save = async (event: FormEvent) => {
		event.preventDefault();
		if (!valid || busy) return;
		setBusy(true);
		try {
			await add({ weight: value, unit: "kg" });
			setText("");
			toast.success(copy.saved);
		} catch (error) {
			toast.error(errorMessage(error, copy.saveError));
		} finally {
			setBusy(false);
		}
	};
	return (
		<form
			data-testid="check-in-weigh-in"
			onSubmit={(event) => void save(event)}
			className="flex flex-col gap-1"
		>
			<label htmlFor="check-in-weight" className="text-xs text-text-muted">
				{copy.weightToday}
			</label>
			<div className="flex gap-2">
				<div className="flex flex-1 items-center rounded-lg bg-surface-2 px-3 focus-within:ring-3 focus-within:ring-accent-ink/40">
					<input
						id="check-in-weight"
						inputMode="decimal"
						autoComplete="off"
						value={text}
						onChange={(event) => setText(event.target.value)}
						disabled={busy}
						aria-label={copy.weightLabel}
						aria-invalid={invalid || undefined}
						aria-describedby={invalid ? "check-in-weight-error" : undefined}
						className="h-9 min-w-0 flex-1 bg-transparent text-text outline-none"
					/>
					<span className="text-xs text-text-muted">kg</span>
				</div>
				<Button type="submit" disabled={!valid} loading={busy}>
					{copy.save}
				</Button>
			</div>
			{invalid ? (
				<p id="check-in-weight-error" className="text-xs text-danger">
					{copy.invalidWeight}
				</p>
			) : null}
		</form>
	);
}
