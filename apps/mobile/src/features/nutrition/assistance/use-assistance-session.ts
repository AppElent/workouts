import { NUTRITION_AI_LIMITS, type PersonalFoodDraft } from "@foundry/core";
import { shippedLibrary } from "@foundry/core/shipped-foods";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAccountWrite } from "../../../data/account-write";
import {
	type ImageInput,
	prepareImage,
} from "../../../data/nutrition-ai-image";
import { usePersonalFoods } from "../../../data/personal-foods";
import { useI18n } from "../../../i18n";
import {
	PREFERENCE_KEYS,
	readLocal,
	writeLocal,
} from "../../../local-store/local-store";
import {
	applyChoices,
	asksFor,
	asksToRemove,
	carryOver,
	chooseInput,
	currentDescription,
	type DeletedRow,
	type Described,
	groundItems,
	isDeletedRow,
	type LabelCheck,
	labelChecks,
	personalFoodDraftFromReading,
	type ReviewItem,
	removedInWords,
	reviewTotals,
	sentenceWithoutRemoved,
	withOmittedRows,
} from "../nutrition-ai";
import {
	AI_TIMEOUT_MS,
	AI_WEB_TIMEOUT_MS,
	type NutritionAiFailure,
	nutritionAiFailure,
	useNutritionAi,
	withAiTimeout,
	worthRetrying,
} from "../use-nutrition-ai";
import {
	type AssistanceFood,
	buildAssistanceFoodCatalog,
} from "./assistance-foods";
import {
	aiSessionForText,
	cacheReview,
	forgetReview,
	readCachedReview,
	type SavedAiSession,
} from "./assistance-history";
import {
	isTypedRow,
	recogniseTypedText,
	type UnmatchedPart,
} from "./typed-recognition";

export type AssistanceProblem =
	| "noFood"
	| "matchFailed"
	| "notApplied"
	| NutritionAiFailure;

/** A follow-up that answers the AI's question: what was asked, then the answer. */
export const ANSWER_MARK = " → ";

const sameWords = (a: string, b: string) =>
	a.trim().toLowerCase().replace(/\s+/g, " ") ===
	b.trim().toLowerCase().replace(/\s+/g, " ");

export type AssistancePhase =
	| {
			readonly kind: "input";
			readonly problem?: AssistanceProblem;
			/** The AI's own sentence on why this could not be logged. */
			readonly detail?: string;
	  }
	| {
			readonly kind: "analysing";
			readonly step: "web" | "reading" | "matching";
	  }
	| {
			readonly kind: "review";
			readonly seen: string;
			readonly items: readonly ReviewItem[];
			/** A name for everything together, for saving as a Personal Food. */
			readonly title?: string;
			readonly brand?: string | null;
			readonly question?: Described["question"];
			/** Pages a web lookup used. */
			readonly sources?: Described["sources"];
			/** Which analysis this came from; a new one resets the screen's choices. */
			readonly analysis?: number;
			/** A refinement failed; the previous review stays. */
			readonly problem?: AssistanceProblem;
			readonly detail?: string;
			/** Typed parts nothing matched: never logged, until help or a pick. */
			readonly unmatched?: readonly UnmatchedPart[];
			/** "Vraag hulp" is working on this part. */
			readonly helping?: string;
	  }
	| {
			readonly kind: "label";
			readonly draft: PersonalFoodDraft;
			readonly checks: readonly LabelCheck[];
	  };

/**
 * One Hulp bij invoeren session: the input, the analysis, and the reviewed
 * items. Logging and the follow-up forms belong to the screen.
 */
export function useAssistanceSession(
	initialText: string,
	/** A logged meal to continue: its review comes back as it was logged. */
	resume?: SavedAiSession,
	/**
	 * Opened from the Log food tray (APP-626): the text was recognised on the
	 * phone, so the review opens at once, with no AI and no consent.
	 */
	typed = false,
) {
	const { locale } = useI18n();
	const ai = useNutritionAi();
	const personalFoods = usePersonalFoods();
	const account = useAccountWrite().subject;
	const [text, setText] = useState(resume?.text ?? initialText);
	const [photo, setPhoto] = useState<string>();
	const [phase, setPhase] = useState<AssistancePhase>({ kind: "input" });
	// Every analysis of a new text is another meal; a correction is not.
	const [mealStarts, setMealStarts] = useState(0);
	// Corrections and answers on top of the last analysis, oldest first.
	const [followUps, setFollowUps] = useState<readonly string[]>(
		resume?.followUps ?? [],
	);
	const [refining, setRefining] = useState(false);
	// Corrected or adjusted by hand: leaving should ask first.
	const [touched, setTouched] = useState(false);
	const [lastReview, setLastReview] = useState<
		| {
				phase: Extract<AssistancePhase, { kind: "review" }>;
				text: string;
				touched: boolean;
				described: { result: Described; image?: ImageInput } | undefined;
				followUps: readonly string[];
				removed: readonly DeletedRow[];
		  }
		| undefined
	>();
	// Rows the person deleted stay deleted, whatever the description says.
	const removed = useRef<readonly DeletedRow[]>([]);
	// What a correction in flight may already have replaced; "Wijzig" undoes it.
	const beforeRefine = useRef<{
		described: { result: Described; image?: ImageInput } | undefined;
		followUps: readonly string[];
		removed: readonly DeletedRow[];
		touched: boolean;
	} | null>(null);
	// Opt-in: a web lookup costs ~1–3 cents against ~0.05 for a plain analysis.
	const [webSearch, setWebSearchState] = useState(
		() => readLocal(PREFERENCE_KEYS.nutritionAiWebSearch) === "1",
	);
	function setWebSearch(on: boolean) {
		setWebSearchState(on);
		writeLocal(PREFERENCE_KEYS.nutritionAiWebSearch, on ? "1" : "0");
	}
	const described = useRef<{ result: Described; image?: ImageInput }>(
		resume ? { result: resume.result } : undefined,
	);
	// The state undoRefine just restored; React's copy is one render behind.
	const beforeRolled = useRef<{
		described: { result: Described; image?: ImageInput } | undefined;
		followUps: readonly string[];
	} | null>(null);
	// A cancelled or superseded analysis must not land.
	const run = useRef(0);
	// Only the parts the phone did not recognise went to the AI; corrections too.
	/** The typed parts the phone did not recognise: all the AI needs to read. */
	const leftovers = (words: string) =>
		recogniseTypedText(words, catalog(), locale)
			.unmatched.map((part) => part.text)
			.join(", ") || undefined;
	/** Shipped and Personal Foods as one catalog, built when asked. */
	function catalog(): readonly AssistanceFood[] {
		return buildAssistanceFoodCatalog(
			shippedLibrary().active,
			personalFoods.list(),
		);
	}
	/** Their saved foods at this moment: built when asked, not on each keystroke. */
	function savedFoodsSignature() {
		let hash = 0;
		for (const char of JSON.stringify(personalFoods.list()))
			hash = (hash * 31 + (char.codePointAt(0) as number)) | 0;
		return String(hash);
	}

	/**
	 * Ground described items in the local library and let the AI pick. Rows a
	 * correction did not touch keep what they had. A failed pick keeps the
	 * description: the rows still show, and the person can choose.
	 */
	async function review(
		result: Described,
		live: () => boolean,
		prior: {
			items: readonly ReviewItem[];
			described: Described["items"];
		} | null,
		timeLeft: () => number,
		remember?: { text: string },
		correction?: string,
		sent?: readonly string[],
		/** Rows recognised on the phone, kept above what the AI adds. */
		local?: {
			readonly items: readonly ReviewItem[];
			readonly unmatched?: readonly UnmatchedPart[];
			/** "Vraag hulp" for one part: no corrections on top, unique keys. */
			readonly help?: boolean;
		},
	) {
		const toGround = prior
			? withOmittedRows(result.items, prior.items, prior.described, correction)
			: result.items;
		// A row brought back belongs to the description of the next correction too.
		if (prior && described.current && toGround.length > result.items.length)
			described.current = {
				...described.current,
				result: { ...result, items: toGround },
			};
		const grounded = groundItems(toGround, catalog(), locale);
		const carried = prior
			? carryOver(
					grounded,
					toGround,
					prior.items,
					prior.described,
					locale,
					correction,
				)
			: [];
		// Products without a match keep their own estimate: no pick needed.
		const pending = grounded.flatMap((item, index) =>
			!carried[index] && (item.kind !== "product" || item.candidates.length > 0)
				? [index]
				: [],
		);
		let choices: Awaited<ReturnType<typeof ai.choose>> = [];
		let failed = false;
		if (pending.length) {
			const input = {
				items: chooseInput(
					pending.map((index) => grounded[index] as ReviewItem),
					pending.map((index) => toGround[index]?.brand ?? null),
				),
			};
			setPhase((p) =>
				p.kind === "analysing" ? { ...p, step: "matching" } : p,
			);
			try {
				choices = await withAiTimeout(
					ai.choose(input).catch((error) => {
						if (!worthRetrying(error)) throw error;
						return ai.choose(input);
					}),
					timeLeft(),
				);
			} catch {
				failed = true;
				// A best guess the person can log or change, marked as a guess.
				choices = pending.flatMap((index, at) => {
					const item = grounded[index];
					const ref =
						item?.kind === "product" ? undefined : item?.candidates[0]?.id;
					return ref ? [{ index: at, ref, estimate: null }] : [];
				});
			}
			if (!live()) return;
		}
		const chosen = applyChoices(
			grounded,
			choices.map((choice) => ({
				...choice,
				index: pending[choice.index] ?? -1,
			})),
			locale,
		);
		const analysed = chosen.map(
			(item, index) =>
				carried[index] ??
				(failed ? { ...item, confidence: "low" as const } : item),
		);
		const items = local
			? [
					...local.items,
					...analysed.map((item) =>
						local.help
							? {
									...item,
									key: `help-${run.current}-${item.key}`,
									helped: true,
								}
							: item,
					),
				]
			: analysed;
		if (remember && !failed && account)
			cacheReview(
				account,
				remember.text,
				locale,
				{ result, items },
				savedFoodsSignature(),
			);
		if (!prior) setLastReview(undefined);
		// "Geen saus" with every number as it was: say so, do not look applied.
		const answered = sent?.at(-1)?.includes(ANSWER_MARK);
		const nothingRemoved =
			prior &&
			!answered &&
			asksToRemove(correction ?? "") &&
			items.length === prior.items.length &&
			Math.abs(
				reviewTotals(items).energy.amount -
					reviewTotals(prior.items).energy.amount,
			) < 1;
		// Nothing happened: the words stay in the field to rephrase.
		if (sent && !nothingRemoved) setFollowUps(sent);
		if (local?.help) {
			setPhase((p) =>
				p.kind === "review"
					? {
							...p,
							items,
							unmatched: local.unmatched,
							helping: undefined,
							...(failed ? { problem: "matchFailed" as const } : {}),
						}
					: p,
			);
			return;
		}
		setPhase({
			kind: "review",
			seen: result.seen,
			title: result.title,
			brand: result.items.find((item) => item.brand)?.brand ?? null,
			question: result.question,
			sources: result.sources,
			analysis: run.current,
			items,
			...(failed
				? { problem: "matchFailed" as const }
				: nothingRemoved
					? { problem: "notApplied" as const }
					: {}),
		});
	}

	function reviewOf(
		result: Described,
		items: readonly ReviewItem[],
		question: Described["question"] | undefined,
	): AssistancePhase {
		return {
			kind: "review",
			seen: result.seen,
			title: result.title,
			brand: result.items.find((item) => item.brand)?.brand ?? null,
			question,
			sources: result.sources,
			analysis: run.current,
			items,
		};
	}

	async function analyse() {
		if (!text.trim() && !photo) return;
		// Back from "Wijzig" with the same words: their corrections still stand.
		if (
			lastReview?.touched &&
			!photo &&
			!webSearch &&
			sameWords(lastReview.text, text)
		) {
			restoreLastReview();
			return;
		}
		// The same words give the same numbers, at once, also without a connection.
		const cacheable = !photo && !webSearch;
		const cached =
			cacheable && account
				? readCachedReview(account, text, locale, savedFoodsSignature())
				: null;
		// What the phone recognises needs no AI: only the rest is sent (APP-626).
		const recognised =
			!cached && !photo && !webSearch
				? recogniseTypedText(text, catalog(), locale)
				: undefined;
		const local =
			recognised?.list && recognised.items.length ? recognised : undefined;
		/** What the phone recognised stays reviewable when the AI cannot help. */
		const localReview = (
			unmatched: readonly UnmatchedPart[],
			problem?: AssistanceProblem,
			detail?: string,
		) => {
			if (!local) return false;
			described.current = undefined;
			setRefining(false);
			setFollowUps([]);
			setTouched(false);
			removed.current = [];
			setLastReview(undefined);
			setPhase({
				kind: "review",
				seen: text.trim(),
				items: local.items,
				...(unmatched.length ? { unmatched } : {}),
				...(problem ? { problem, detail } : {}),
			});
			return true;
		};
		if (local && !local.unmatched.length) {
			run.current += 1;
			setMealStarts((count) => count + 1);
			localReview([]);
			return;
		}
		if (!cached && !ai.online) {
			if (local) {
				run.current += 1;
				setMealStarts((count) => count + 1);
				localReview(local.unmatched, "offline");
				return;
			}
			setPhase({ kind: "input", problem: "offline" });
			return;
		}
		const current = ++run.current;
		const live = () => run.current === current;
		setRefining(false);
		setFollowUps([]);
		setMealStarts((count) => count + 1);
		setTouched(false);
		removed.current = [];
		if (cached) {
			described.current = { result: cached.result };
			setLastReview(undefined);
			setPhase(reviewOf(cached.result, cached.items, cached.result.question));
			return;
		}
		// One deadline for everything this analysis waits on.
		const deadline =
			Date.now() + (webSearch ? AI_WEB_TIMEOUT_MS : AI_TIMEOUT_MS);
		const timeLeft = () => Math.max(0, deadline - Date.now());
		setPhase({ kind: "analysing", step: webSearch ? "web" : "reading" });
		try {
			let image: ImageInput | undefined;
			if (photo) image = await withAiTimeout(prepareImage(photo), timeLeft());
			const result = await withAiTimeout(
				ai.describe({
					text: local ? leftovers(text) : text.trim() || undefined,
					image,
					locale,
					webSearch: webSearch || undefined,
				}),
				timeLeft(),
			);
			if (!live()) return;
			if (result.kind === "label" && image) {
				const reading = await withAiTimeout(
					ai.readLabel({ image, locale }),
					timeLeft(),
				);
				if (!live()) return;
				setPhase(
					reading.isLabel
						? {
								kind: "label",
								draft: personalFoodDraftFromReading(reading),
								checks: labelChecks(reading),
							}
						: { kind: "input", problem: "noFood", detail: result.seen },
				);
				return;
			}
			if (result.kind !== "meal") {
				if (!localReview(local?.unmatched ?? [], "noFood", result.seen))
					setPhase({ kind: "input", problem: "noFood", detail: result.seen });
				return;
			}
			described.current = { result, image };
			await review(
				result,
				live,
				null,
				timeLeft,
				cacheable ? { text } : undefined,
				undefined,
				undefined,
				local ? { items: local.items } : undefined,
			);
		} catch (error) {
			if (!live()) return;
			const problem = nutritionAiFailure(error);
			if (!localReview(local?.unmatched ?? [], problem))
				setPhase({ kind: "input", problem });
		}
	}

	/**
	 * A correction or an answer to the AI's question: a new analysis with the
	 * previous result as context. The current review stays until it lands.
	 */
	async function refine(followUp: string) {
		const previous = described.current;
		if (!followUp.trim() || !previous || refining) return;
		const current = ++run.current;
		const live = () => run.current === current;
		const next = [...followUps, followUp.trim()];
		if (!ai.online) {
			setPhase((p) =>
				p.kind === "review"
					? { ...p, problem: "offline", detail: undefined }
					: p,
			);
			return;
		}
		const all = phase.kind === "review" ? phase.items : [];
		// Rows the phone recognised are not the AI's to describe again.
		const localRows = all.filter(isTypedRow);
		const rows = all.filter((row) => !isTypedRow(row));
		const deadline = Date.now() + AI_TIMEOUT_MS;
		const timeLeft = () => Math.max(0, deadline - Date.now());
		const gone: readonly DeletedRow[] = [
			...removed.current,
			...previous.result.items
				.filter((item) => !rows.some((row) => row.described === item.name))
				.map((item) => ({ name: item.name, searchTerms: item.searchTerms })),
		];
		beforeRefine.current = {
			described: previous,
			followUps,
			removed: removed.current,
			touched,
		};
		setRefining(true);
		setPhase((p) =>
			p.kind === "review" ? { ...p, problem: undefined, detail: undefined } : p,
		);
		try {
			const result = await withAiTimeout(
				ai.describe({
					// A photo-only meal continued later has neither photo nor text.
					text:
						(localRows.length ? leftovers(text) : undefined) ??
						(text.trim() ||
							(previous.image ? undefined : previous.result.seen)),
					image: previous.image,
					locale,
					previous: JSON.stringify({
						seen: previous.result.seen,
						title: previous.result.title,
						items: currentDescription(rows, previous.result.items),
						removedByPerson: gone.map((row) => row.name),
					}),
					// Older follow-ups are already in the previous result.
					followUps: next.slice(-NUTRITION_AI_LIMITS.maxFollowUps),
				}),
				timeLeft(),
			);
			if (!live()) return;
			if (result.kind !== "meal") {
				setPhase((p) =>
					p.kind === "review"
						? { ...p, problem: "noFood", detail: result.seen }
						: p,
				);
				return;
			}
			// A deleted row returns only if this correction asks for it. A row the
			// AI kept by its id is not one of them, whatever it is called now.
			const correction = followUp.split(ANSWER_MARK).pop() ?? followUp;
			const stillGone = gone.filter((row) => !asksFor(correction, [row.name]));
			const kept = result.items.filter(
				(item) =>
					rows.some((row) => row.key === item.id) ||
					!isDeletedRow(item, stillGone),
			);
			// Nothing left to show: the review stays as it was, and the text too.
			if (!kept.length) {
				setPhase((p) =>
					p.kind === "review" ? { ...p, problem: "notApplied" } : p,
				);
				return;
			}
			removed.current = stillGone;
			// Keep the sources of the lookup the refinement builds on.
			const refined = {
				result: {
					...result,
					...sentenceWithoutRemoved(
						result,
						[
							...stillGone,
							...removedInWords(correction),
							...previous.result.items.filter(
								(item) =>
									!kept.some((row) => row.name === item.name) &&
									!kept.some((row) =>
										rows.some(
											(old) =>
												old.key === row.id && old.described === item.name,
										),
									),
							),
						].map((row) => ({ name: row.name, searchTerms: row.searchTerms })),
						kept.map((row) => row.name),
					),
					items: kept,
					sources: result.sources.length
						? result.sources
						: previous.result.sources,
				},
				image: previous.image,
			};
			described.current = refined;
			setTouched(true);
			await review(
				refined.result,
				live,
				{ items: rows, described: previous.result.items },
				timeLeft,
				undefined,
				correction,
				next,
				localRows.length ? { items: localRows } : undefined,
			);
		} catch (error) {
			if (live())
				setPhase((p) =>
					p.kind === "review"
						? {
								...p,
								problem: nutritionAiFailure(error),
							}
						: p,
				);
		} finally {
			if (live()) {
				setRefining(false);
				beforeRefine.current = null;
			}
		}
	}

	/** Back to the review "Wijzig" left, with everything that belongs to it. */
	function restoreLastReview() {
		if (!lastReview) return;
		run.current += 1;
		setText(lastReview.text);
		setTouched(lastReview.touched);
		described.current = lastReview.described;
		setFollowUps(lastReview.followUps);
		removed.current = lastReview.removed;
		setRefining(false);
		setPhase(lastReview.phase);
	}

	/** Leaving a correction halfway: nothing of it stays. */
	function undoRefine() {
		const before = beforeRefine.current;
		beforeRefine.current = null;
		if (!refining || !before) return touched;
		beforeRolled.current = before;
		described.current = before.described;
		setFollowUps(before.followUps);
		removed.current = before.removed;
		setTouched(before.touched);
		return before.touched;
	}

	/**
	 * "Vraag hulp" on one unmatched typed part: one analysis of that part
	 * only. What is already recognised stays as it is.
	 */
	async function helpWith(key: string) {
		if (phase.kind !== "review" || phase.helping) return;
		const part = phase.unmatched?.find((item) => item.key === key);
		if (!part) return;
		if (!ai.online) {
			setPhase((p) => (p.kind === "review" ? { ...p, problem: "offline" } : p));
			return;
		}
		const current = ++run.current;
		const live = () => run.current === current;
		const deadline = Date.now() + AI_TIMEOUT_MS;
		const timeLeft = () => Math.max(0, deadline - Date.now());
		setPhase((p) =>
			p.kind === "review"
				? { ...p, helping: key, problem: undefined, detail: undefined }
				: p,
		);
		const failed = (problem: AssistanceProblem, detail?: string) =>
			setPhase((p) =>
				p.kind === "review" ? { ...p, helping: undefined, problem, detail } : p,
			);
		try {
			const result = await withAiTimeout(
				ai.describe({ text: part.text, locale }),
				timeLeft(),
			);
			if (!live()) return;
			if (result.kind !== "meal" || !result.items.length) {
				failed("noFood", result.seen);
				return;
			}
			setTouched(true);
			const rows = phase.items;
			await review(
				result,
				live,
				null,
				timeLeft,
				undefined,
				undefined,
				undefined,
				{
					items: rows,
					unmatched: (phase.unmatched ?? []).filter((item) => item.key !== key),
					help: true,
				},
			);
		} catch (error) {
			if (live()) failed(nutritionAiFailure(error));
		}
	}

	// Recognised on the phone: the review at once, nothing sent anywhere.
	// biome-ignore lint/correctness/useExhaustiveDependencies: once, on open
	useEffect(() => {
		if (!typed || resume) return;
		const recognised = recogniseTypedText(initialText, catalog(), locale);
		setPhase({
			kind: "review",
			seen: initialText.trim(),
			items: recognised.items,
			unmatched: recognised.unmatched,
		});
	}, []);

	// Continuing a logged meal: its review exactly as it was logged.
	// biome-ignore lint/correctness/useExhaustiveDependencies: once, on open
	useEffect(() => {
		if (!resume) return;
		setPhase(reviewOf(resume.result, resume.items, null));
	}, []);

	const repeat = useMemo(
		() => (photo || !account ? null : aiSessionForText(account, text)),
		[photo, text, account],
	);

	return {
		ai,
		mealStarts,
		touched,
		/** Typed or chosen but not analysed yet: leaving would lose it. */
		inputChanged:
			(phase.kind === "input" || phase.kind === "analysing") &&
			(Boolean(photo) || !sameWords(text, resume?.text ?? initialText)),
		/** The meal last logged from exactly this text: no AI call, same numbers. */
		repeat: repeat?.repeatable ? repeat : null,
		applyRepeat: () => {
			if (!repeat) return;
			run.current += 1;
			described.current = { result: repeat.result };
			removed.current = [];
			setRefining(false);
			setFollowUps(repeat.followUps);
			setMealStarts((count) => count + 1);
			setTouched(false);
			setLastReview(undefined);
			setPhase(reviewOf(repeat.result, repeat.items, null));
		},
		/** Undoes "Wijzig" while the input has not been analysed again. */
		canGoBackToReview: lastReview !== undefined,
		backToReview: restoreLastReview,
		/** What was logged is what these words mean from now on, until it is undone. */
		rememberLogged: () => {
			const words = text;
			const result = described.current?.result;
			if (
				result &&
				phase.kind === "review" &&
				!photo &&
				!described.current?.image &&
				(resume?.repeatable ?? true) &&
				text.trim() &&
				account
			)
				cacheReview(
					account,
					text,
					locale,
					{ result, items: phase.items },
					savedFoodsSignature(),
				);
			return () => {
				if (account) forgetReview(account, words, locale);
			};
		},
		/** What a logged meal needs to be continued later. */
		context: () =>
			described.current &&
			phase.kind === "review" &&
			phase.analysis !== undefined
				? {
						text: text.trim(),
						result: described.current.result,
						followUps,
						items: phase.items,
						repeatable: !photo && (resume?.repeatable ?? true),
					}
				: undefined,
		text,
		setText,
		photo,
		setPhoto,
		phase,
		analyse,
		refine,
		refining,
		webSearch,
		setWebSearch,
		followUps,
		cancel: () => {
			run.current += 1;
			undoRefine();
			setRefining(false);
			setPhase({ kind: "input" });
		},
		/** "Wijzig": back to the input with everything still in it. */
		edit: () => {
			run.current += 1;
			const stillTouched = undoRefine();
			const rolledBack = {
				described: beforeRolled.current?.described ?? described.current,
				followUps: beforeRolled.current?.followUps ?? followUps,
				removed: removed.current,
			};
			beforeRolled.current = null;
			setRefining(false);
			if (phase.kind === "review")
				setLastReview({
					phase: { ...phase, problem: undefined, detail: undefined },
					text,
					touched: stillTouched,
					described: rolledBack.described,
					followUps: rolledBack.followUps,
					removed: rolledBack.removed,
				});
			setPhase({ kind: "input" });
		},
		setItems: (items: readonly ReviewItem[]) => {
			setTouched(true);
			const known = described.current;
			if (phase.kind !== "review") return;
			const gone = phase.items.filter(
				(row) => !items.some((item) => item.key === row.key),
			);
			const sentence = sentenceWithoutRemoved(
				phase,
				gone.map((row) => ({
					name: row.described,
					searchTerms:
						known?.result.items.find((item) => item.name === row.described)
							?.searchTerms ?? [],
				})),
				items.map((item) => item.described),
			);
			// A later correction starts from the same sentence as this review.
			if (known)
				described.current = {
					...known,
					result: { ...known.result, ...sentence },
				};
			setPhase(
				(current): AssistancePhase =>
					current.kind === "review"
						? { ...current, ...sentence, items }
						: current,
			);
		},
		showItems: (seen: string, items: readonly ReviewItem[]) =>
			setPhase({ kind: "review", seen, items }),
		helpWith,
		/** "Kies zelf": the part leaves this review for a search of its own. */
		dropUnmatched: (key: string) =>
			setPhase((p) =>
				p.kind === "review"
					? {
							...p,
							unmatched: p.unmatched?.filter((item) => item.key !== key),
						}
					: p,
			),
	};
}
