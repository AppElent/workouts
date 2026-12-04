import {
	type FoodVisual,
	type MealSlot,
	NUTRIENT_KEYS,
	type PersonalFood,
	type PersonalFoodDraft,
	type ShippedFood,
	type SupplementaryServing,
} from "@foundry/core";
import {
	foodSnapshot,
	forkShippedFood,
	shippedLibrary,
} from "@foundry/core/shipped-foods";
import { Stack, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useMemo, useRef, useState } from "react";
import {
	FlatList,
	Keyboard,
	Pressable,
	ScrollView,
	StyleSheet,
	type TextInputInstance,
	View,
} from "react-native";
import type { SearchBarCommands } from "react-native-screens";
import { useStalledOffline } from "../../../convex/stalled-offline";
import type { LoggedEntries } from "../../../data/nutrition-diary";
import { useNutritionDrafts } from "../../../data/nutrition-drafts";
import {
	comboSourceKey,
	libraryIdsFromSourceKeys,
	portionMemoryFor,
	rememberedSelection,
	useFoodShortcuts,
} from "../../../data/nutrition-shortcuts";
import { useOpenFoodFacts } from "../../../data/open-food-facts-context";
import type { Combo } from "../../../data/personal-food-model";
import { usePersonalFoods } from "../../../data/personal-foods";
import { usePersonalMeasures } from "../../../data/personal-measures";
import {
	useCachedSupplementaryServings,
	useSupplementaryServings,
} from "../../../data/supplementary-servings";
import { formatLongDate, todayIsoDate } from "../../../dates/calendar-day";
import { haptics } from "../../../feedback/haptics";
import {
	modalAnimation,
	useReduceMotion,
} from "../../../feedback/reduce-motion";
import { fmt, localizeDecimal, plural, useI18n } from "../../../i18n";
import {
	radius,
	spacing,
	type Tokens,
	useThemedStyles,
	useTokens,
} from "../../../theme";
import { useConfirm } from "../../../ui/confirm-dialog";
import { DatePickerSheet } from "../../../ui/date-picker-sheet";
import { Modal } from "../../../ui/modal";
import { PageSheet } from "../../../ui/page-sheet";
import { isIOS26OrLater } from "../../../ui/platform";
import { SkeletonBlock, SkeletonGroup } from "../../../ui/skeleton";
import type { RowAction } from "../../../ui/swipeable-row";
import { AppText } from "../../../ui/text";
import { useToast } from "../../../ui/toast";
import { useWriteFailureMessage } from "../../../ui/use-screen-write";
import {
	comboLogEntries,
	comboLogPlan,
	comboPlanEnergy,
} from "../combo/combo-log-plan";
import { BarcodeScanner } from "../components/barcode-scanner";
import type { FoodRowPosition } from "../components/food-row-layout";
import { NutritionDestinationMenu } from "../components/nutrition-destination-menu";
import { NutritionScopeChip } from "../components/nutrition-scope-chip";
import { requestDiaryDate } from "../diary/use-diary-date-request";
import { useFoodAuthoringIntent } from "../food-authoring-intent";
import { PersonalFoodEditor } from "../personal-food/personal-food-editor";
import { foodVisualForShippedFood } from "../shipped-food-visual";
import { useCaptureDraftResolution } from "../use-capture-draft-resolution";
import { useDeleteDiaryEntry } from "../use-delete-diary-entry";
import { useDiaryWrite } from "../use-diary-write";
import { useMealDestinationMenu } from "../use-meal-destination-menu";
import { LogFoodAmountSheet } from "./components/log-food-amount-sheet";
import { LogFoodBarcodeSheet } from "./components/log-food-barcode-sheet";
import { LogFoodComboRow } from "./components/log-food-combo-row";
import {
	LogFoodDescribeRow,
	LogFoodEmptyState,
} from "./components/log-food-empty-state";
import { LogFoodFindControls } from "./components/log-food-find-controls";
import { LogFoodMealSummary } from "./components/log-food-meal-summary";
import type { LogFoodMenuProps } from "./components/log-food-menu-props";
import { LogFoodOffSection } from "./components/log-food-off-section";
import { LogFoodReplacedPart } from "./components/log-food-replaced-part";
import { LogFoodRow } from "./components/log-food-row";
import { LogFoodSectionHeader } from "./components/log-food-section-header";
import { LogFoodTargetHeader } from "./components/log-food-target-header";
import { LogFoodToolbar } from "./components/log-food-toolbar";
import {
	LogFoodFloatingTypedTray,
	LogFoodTypedTray,
	TYPED_TRAY_GAP,
} from "./components/log-food-typed-tray";
import {
	compactEnergyPer100,
	offFailureMessage,
	quickEnergyAmount,
} from "./log-food-captions";
import {
	type FoodBrowserTab,
	type FoodFilter,
	type FoodSelection,
	selectionSourceKey,
	servingChoices,
	servingPreview,
} from "./log-food-selection";
import { logFoodItemKey, useLogFoodItems } from "./use-log-food-items";
import { useLogFoodQueryRequest } from "./use-log-food-query-request";
import {
	type LogFoodTargetParams,
	useLogFoodTarget,
} from "./use-log-food-target";
import { useOffSearch } from "./use-off-search";
import { typedSearchQuery, useTypedTray } from "./use-typed-tray";

/** Scope chips, in the order they are offered. `pool` leads because it is the default. */
const SCOPE_CHIPS = [
	{ scope: "pool", copyKey: "pool" },
	{ scope: "recent", copyKey: "recent" },
	{ scope: "favorites", copyKey: "favorites" },
	{ scope: "combos", copyKey: "combos" },
	{ scope: "recipes", copyKey: "recipes" },
	{ scope: "all", copyKey: "allFoods" },
] as const satisfies readonly {
	readonly scope: FoodBrowserTab;
	readonly copyKey:
		| "pool"
		| "recent"
		| "favorites"
		| "combos"
		| "recipes"
		| "allFoods";
}[];

/** How long a row's + shows ✓ after a quick log. */
const JUST_LOGGED_MS = 2000;
const NOTE_WRITE = "note";
/**
 * iOS 26+: the search field floats above the keyboard, and the system inset
 * stops at the keyboard. Without this clearance the last results rest under
 * the field, where a tap on a row's + lands on its close button instead: the
 * keyboard closes and nothing logs (APP-56).
 */
const FLOATING_SEARCH_CLEARANCE = 64;

/** A new Personal Food with nothing filled in but the name and the barcode. */
function blankFoodDraft(
	name: string,
	barcode?: string,
	visual?: FoodVisual,
): PersonalFoodDraft {
	return {
		name: { en: name, nl: name },
		baseUnit: "g",
		nutrients: Object.fromEntries(
			NUTRIENT_KEYS.map((key) => [key, { kind: "absent" }]),
		) as PersonalFoodDraft["nutrients"],
		...(visual ? { visual } : {}),
		servings: [],
		provenance: {
			recordOrigin: "personal",
			nutritionSource: "manual",
			locallyEdited: false,
			...(barcode ? { barcode } : {}),
		},
	};
}

/** Estimated values for one portion, as a one-off or AI entry hands over. */
function portionFoodDraft(
	name: string,
	nutrients: PersonalFoodDraft["nutrients"],
	portion: string,
	visual?: FoodVisual,
): PersonalFoodDraft {
	return {
		...blankFoodDraft(name, undefined, visual),
		baseUnit: "serving",
		estimated: true,
		nutritionBasis: {
			kind: "perServing",
			label: { en: portion, nl: portion },
		},
		nutrients,
	};
}

/** A correction is a new local food, never an edit of the shipped record. */
function correctionDraft(
	food: ShippedFood,
	supplementary: readonly SupplementaryServing[],
): PersonalFoodDraft {
	const original = forkShippedFood(food);
	const visual = foodVisualForShippedFood(food);
	return {
		...original,
		servings: [
			...original.servings,
			...supplementary
				.filter((item) => item.unit === food.baseUnit)
				.map((item) => ({
					label: { en: item.name, nl: item.name },
					amount: item.amount,
				})),
		],
		...(visual ? { visual } : {}),
	};
}

/**
 * Finding and logging food into one meal on one day.
 *
 * The title is the destination ("Lunch ⌄", day below). On iOS 26 search and
 * its companion actions sit in the system bottom toolbar; elsewhere the same
 * actions are an in-content row. Local results come first; Open Food Facts is
 * its own section under them. A row's + logs at once and offers undo, and the
 * meal summary shows — and lets you fix — what is already in the meal.
 */
export function LogFoodScreen({
	meal,
	date: initialDate,
	draftId,
	initialQuery,
	initialCreateKind,
	target,
	onClose,
}: {
	meal: MealSlot;
	date: string;
	draftId?: string;
	initialQuery?: string;
	initialCreateKind?: "personal" | "recipe";
	/**
	 * Browser target mode: a picked food goes into this combo, added at the
	 * end or in the place of `replacePartId`, instead of into the diary.
	 */
	target?: LogFoodTargetParams;
	onClose: () => void;
}) {
	const colors = useTokens();
	const styles = useThemedStyles(createStyles);
	const { t, locale } = useI18n();
	const copy = t.nutrition.logFood;
	const router = useRouter();
	const authoringIntent = useFoodAuthoringIntent();
	const shortcuts = useFoodShortcuts();
	const cachedServings = useCachedSupplementaryServings();
	const write = useDiaryWrite();
	const reduceMotion = useReduceMotion();

	const browserTarget = useLogFoodTarget(target, {
		onClose,
		onAdded: markJustLogged,
	});
	const personalMeasures = usePersonalMeasures();
	const openFoodFacts = useOpenFoodFacts();
	const confirm = useConfirm();
	const toast = useToast();
	const writeFailureMessage = useWriteFailureMessage();
	const { deleteEntry } = useDeleteDiaryEntry();
	const offline = useStalledOffline(true);
	const bottomToolbar = isIOS26OrLater();
	const searchBarRef = useRef<SearchBarCommands>(null);
	const searchInputRef = useRef<TextInputInstance>(null);
	const seedQuery = initialQuery ?? browserTarget?.initialQuery;
	const [query, setQuery] = useState(seedQuery ?? "");
	const [trayHeight, setTrayHeight] = useState(0);
	const [dragging, setDragging] = useState(false);
	// Read once per mount: a browser whose "Vandaag" target moves under the
	// person because midnight passed mid-session is worse than one that is
	// right again on the next visit.
	const [today] = useState(todayIsoDate);
	const [date, setDate] = useState(initialDate);
	const drafts = useNutritionDrafts({
		startDate: date,
		endDate: date,
		recordId: draftId,
	});
	const [showCalendar, setShowCalendar] = useState(false);
	/*
	 * Arriving to author a recipe scopes the list to recipes; everything else
	 * lands on the pool, which already searches the whole catalogue.
	 */
	const [filter, setFilter] = useState<FoodFilter>(
		initialCreateKind === "recipe" ? "recipes" : "pool",
	);
	const [selectedMeal, setSelectedMeal] = useState<MealSlot>(meal);
	const [mealOpen, setMealOpen] = useState(false);
	const [mealFlash, setMealFlash] = useState(0);
	// Rows logged with + show ✓ briefly (design: "✓ op de rij").
	const [justLogged, setJustLogged] = useState<ReadonlyMap<string, number>>(
		() => new Map(),
	);
	useEffect(() => {
		if (!justLogged.size) return;
		const timer = setTimeout(
			() =>
				setJustLogged(
					(current) =>
						new Map([...current].filter(([, until]) => until > Date.now())),
				),
			Math.max(0, Math.min(...justLogged.values()) - Date.now()),
		);
		return () => clearTimeout(timer);
	}, [justLogged]);
	const servingPendingRef = useRef(false);
	const [servingPending, setServingPending] = useState(false);
	const [selectedFood, setSelectedFood] = useState<FoodSelection>();
	/** A food saved in the editor sheet, opened once that sheet is gone. */
	const [afterEditor, setAfterEditor] = useState<PersonalFood>();
	const completingReview = useRef(false);
	const supplementary = useSupplementaryServings(
		selectedFood?.kind === "shipped" ? selectedFood.food.id : undefined,
	);
	const [editingFood, setEditingFood] = useState<PersonalFood>();
	const [forkDraft, setForkDraft] = useState<PersonalFoodDraft>();
	const [newFoodSeed, setNewFoodSeed] = useState<PersonalFoodDraft>();
	/** The new food starts with the label camera (unknown barcode). */
	const [scanLabelOnOpen, setScanLabelOnOpen] = useState(false);
	const [creatingFood, setCreatingFood] = useState(
		initialCreateKind !== undefined,
	);
	// Switching from a one-off back to a food: start it with what was typed.
	useEffect(() => {
		const { intent, seed } = authoringIntent;
		if (!intent || intent === "oneOff") return;
		setFilter(intent === "recipe" ? "recipes" : "pool");
		if (seed)
			setNewFoodSeed(
				seed.nutrients
					? portionFoodDraft(
							seed.name,
							seed.nutrients,
							t.nutrition.foodEditor.form.serving,
							seed.visual,
						)
					: blankFoodDraft(seed.name, undefined, seed.visual),
			);
		setCreatingFood(true);
		authoringIntent.consume();
	}, [authoringIntent, t.nutrition.foodEditor.form.serving]);
	const [scanning, setScanning] = useState(false);
	const [barcodeStatus, setBarcodeStatus] = useState<string>();
	const [unknownBarcode, setUnknownBarcode] = useState<string>();
	const [linkingBarcode, setLinkingBarcode] = useState<string>();
	// A typed list searches its active part only (APP-626).
	const searchQuery =
		browserTarget || linkingBarcode ? query : typedSearchQuery(query);
	const [reviewingImport, setReviewingImport] = useState<PersonalFoodDraft>();
	useCaptureDraftResolution(drafts, draftId);
	// The native search bar owns its text; seed it with a note being resolved.
	// The header mounts it a few frames after this screen, so wait for it.
	useEffect(() => {
		if (!bottomToolbar || !seedQuery) return;
		let frame = 0;
		let tries = 0;
		const seed = () => {
			if (searchBarRef.current) searchBarRef.current.setText(seedQuery);
			else if (tries++ < 30) frame = requestAnimationFrame(seed);
		};
		seed();
		return () => cancelAnimationFrame(frame);
	}, [bottomToolbar, seedQuery]);

	const recentShortcuts = shortcuts.recent(selectedMeal);
	const favoriteShortcuts = shortcuts.favorites();
	const favoriteKeys = useMemo(
		() => new Set(favoriteShortcuts.map((shortcut) => shortcut.sourceKey)),
		[favoriteShortcuts],
	);
	const [cataloguePage, setCataloguePage] = useState({ query, limit: 100 });
	const catalogueLimit =
		cataloguePage.query === query ? cataloguePage.limit : 100;
	const personalFoods = usePersonalFoods({
		forkSearch: { locale, limit: catalogueLimit },
		browse: {
			query: searchQuery,
			...(filter === "recipes"
				? { category: "recipe" as const }
				: filter === "combos"
					? { category: "combo" as const }
					: {}),
		},
		ids: libraryIdsFromSourceKeys(
			[...recentShortcuts, ...favoriteShortcuts].map((item) => item.sourceKey),
		),
	});
	const browsed = useLogFoodItems({
		catalogueLimit,
		query: searchQuery,
		filter,
		locale,
		personalFoods,
		recentShortcuts,
		favoriteShortcuts,
		messages: t.nutrition,
		copy,
	});
	// Recents, favorites and Combos resolve from separate reads; showing each as
	// it lands reorders the list under the finger. Hold it until they settle
	// once, with a cap so a slow or offline read never hides the list.
	const [settled, setSettled] = useState(() => !personalFoods.loading);
	useEffect(() => {
		if (settled) return;
		const cap = setTimeout(() => setSettled(true), 1500);
		const quiet = personalFoods.loading
			? undefined
			: setTimeout(() => setSettled(true), 150);
		return () => {
			clearTimeout(cap);
			if (quiet) clearTimeout(quiet);
		};
	}, [settled, personalFoods.loading]);
	// A combo cannot hold another combo.
	const items = !settled
		? []
		: browserTarget
			? browsed.filter((item) => item.kind !== "combo")
			: browsed;
	const off = useOffSearch(searchQuery, {
		client: openFoodFacts,
		online: !offline,
		isImported: (barcode) => Boolean(personalFoods.findByBarcode(barcode)),
	});
	const tray = useTypedTray({
		query,
		enabled: !browserTarget && !linkingBarcode,
		locale,
		personalFoods: () => personalFoods.list(),
		copy,
	});
	const trayContent = tray.content;
	const floatingTray = bottomToolbar && trayContent !== undefined;
	/** "Controleer ›": the review of what the phone recognised, with no AI. */
	const reviewTyped = () => {
		Keyboard.dismiss();
		router.push({
			pathname: "/nutrition-assistance",
			params: {
				date,
				meal: selectedMeal,
				from: "food",
				typed: "1",
				text: query.trim(),
				...(draftId ? { draftId } : {}),
			},
		});
	};
	const destination = useMealDestinationMenu({
		date,
		meal: selectedMeal,
		today,
		onSelectMeal: setSelectedMeal,
		onOtherDay: () => setShowCalendar(true),
	});
	const { entriesFor, energyLabel } = destination;
	const mealEntries = entriesFor(selectedMeal);
	const mealName = t.nutrition.meals[selectedMeal];
	const catalogueSize = useMemo(() => shippedLibrary().active.length, []);
	const hasQuery = query.trim().length > 0;
	const hasSearch = searchQuery.trim().length > 0;
	// Whether Open Food Facts is showing (or about to show) something for this
	// query; if not, an empty local list is a dead end that needs a way out.
	const offAnswering = ["loading", "found", "cooling"].includes(off.state.kind);

	function changeDate(next: string) {
		setDate(next);
		// The diary underneath follows, so going back shows where this went.
		requestDiaryDate(next);
	}

	/** Text the typed review hands back: what was not logged, or a part to pick. */
	function replaceQuery(next: string) {
		setQuery(next);
		if (bottomToolbar) searchBarRef.current?.setText(next);
	}
	useLogFoodQueryRequest(replaceQuery);

	function closeEditor() {
		setCreatingFood(false);
		setEditingFood(undefined);
		setForkDraft(undefined);
		setNewFoodSeed(undefined);
		setScanLabelOnOpen(false);
	}

	function showSavedFood(food: PersonalFood) {
		// The amount sheet can only present once the editor sheet is fully gone;
		// presenting during its dismissal failed and left a layer blocking taps.
		setAfterEditor(food);
	}

	/** A search result is read again by barcode, for its serving and brand. */
	async function reviewOffResult(draft: PersonalFoodDraft) {
		if (completingReview.current) return;
		completingReview.current = true;
		try {
			setReviewingImport(await openFoodFacts.complete(draft));
		} finally {
			completingReview.current = false;
		}
	}

	function createFood(name: string, barcode?: string, scanLabel = false) {
		setNewFoodSeed(blankFoodDraft(name, barcode));
		setScanLabelOnOpen(scanLabel);
		setCreatingFood(true);
	}

	function startCorrection(food: ShippedFood) {
		setForkDraft(correctionDraft(food, cachedServings(food.id)));
		setSelectedFood(undefined);
	}

	async function deletePersonalFood(food: PersonalFood) {
		// Deleting a correction restores the shipped food to search, which is a
		// different promise from deleting a Personal Food that stands alone.
		const isCorrection = food.provenance.forkedFrom !== undefined;
		const approved = await confirm({
			title: isCorrection
				? t.nutrition.fork.deleteTitle
				: t.nutrition.personalFood.deleteTitle,
			message: isCorrection
				? t.nutrition.fork.deleteBody
				: t.nutrition.personalFood.deleteBody,
			confirmLabel: t.nutrition.personalFood.delete,
			cancelLabel: t.nutrition.personalFood.cancel,
			destructive: true,
		});
		if (!approved) return;
		await write.run(t.nutrition.personalFood.deleteFailure, async () => {
			await personalFoods.remove(food.id);
			setSelectedFood(undefined);
		});
	}

	async function handleBarcodeScanned(barcode: string) {
		setBarcodeStatus(t.nutrition.barcode.lookingUp);
		try {
			const localMatch = personalFoods.lookupBarcode
				? await personalFoods.lookupBarcode(barcode)
				: personalFoods.findByBarcode(barcode);
			if (localMatch) {
				setScanning(false);
				setSelectedFood({ kind: "personal", food: localMatch });
				return;
			}
			const outcome = await openFoodFacts.lookupBarcode(barcode);
			setScanning(false);
			if (outcome.kind === "found") {
				setReviewingImport(outcome.draft);
				return;
			}
			if (outcome.kind === "not-found") {
				setUnknownBarcode(barcode);
				return;
			}
			toast.error(
				offline
					? copy.offline
					: offFailureMessage(outcome.kind, t.nutrition.foodImport, false),
			);
		} catch (error) {
			setScanning(false);
			toast.error(
				writeFailureMessage(error, t.nutrition.foodImport.unavailable),
			);
		} finally {
			setBarcodeStatus(undefined);
		}
	}

	/** "Zoek op naam": the barcode goes to the Personal Food picked next. */
	async function linkBarcode(food: PersonalFood, barcode: string) {
		const existing = food.provenance.barcode;
		if (existing && existing !== barcode) {
			const approved = await confirm({
				title: copy.replaceBarcodeTitle,
				message: fmt(copy.replaceBarcodeBody, {
					food: food.name[locale],
					barcode: existing,
				}),
				confirmLabel: copy.replaceBarcodeConfirm,
				cancelLabel: copy.cancel,
			});
			if (!approved) return false;
		}
		const linked = await write.run(copy.barcodeLinkFailure, async () => {
			const { id: _id, createdAt: _c, updatedAt: _u, ...draft } = food;
			await personalFoods.update(food.id, {
				...draft,
				provenance: { ...food.provenance, barcode },
			});
			setLinkingBarcode(undefined);
			toast.success(fmt(copy.barcodeLinked, { food: food.name[locale] }));
			return true;
		});
		return linked ?? false;
	}

	async function openFood(selection: FoodSelection) {
		if (linkingBarcode) {
			// Only a Personal Food can carry the barcode; a shipped pick is just
			// logged, and either way the linking task is over.
			if (selection.kind === "personal")
				await linkBarcode(selection.food, linkingBarcode);
			else setLinkingBarcode(undefined);
		}
		setSelectedFood(selection);
	}

	async function saveAsNote() {
		await write.run(
			t.nutrition.drafts.saveFailure,
			async () => {
				await drafts.create({ date, meal: selectedMeal, note: query });
				onClose();
			},
			NOTE_WRITE,
		);
	}

	function resolveQuickSelection(selection: FoodSelection) {
		const choices = servingChoices(
			selection,
			personalMeasures,
			selection.kind === "shipped" ? cachedServings(selection.food.id) : [],
		);
		const sourceKey = selectionSourceKey(selection);
		// A combo part starts at the default portion, not the last one logged.
		const remembered = browserTarget
			? undefined
			: rememberedSelection(
					choices,
					selection.food.baseUnit,
					shortcuts.get(sourceKey)?.portion,
				);
		const option =
			remembered?.option ??
			choices.find((choice) => choice.kind !== "personal-measure");
		const quantity =
			remembered?.quantity ??
			(option?.kind === "base-unit" && option.unit !== "serving" ? 100 : 1);
		return option && quantity > 0 ? { option, quantity } : undefined;
	}

	/** The row's + turns into ✓ for a moment after it added the food. */
	function markJustLogged(sourceKey: string) {
		setJustLogged((keys) =>
			new Map(keys).set(sourceKey, Date.now() + JUST_LOGGED_MS),
		);
	}

	function celebrateLogged(
		sourceKey: string,
		food: string,
		logged: LoggedEntries,
	) {
		haptics.entryLogged();
		setMealFlash((key) => key + 1);
		markJustLogged(sourceKey);
		write.confirmLogged(
			fmt(copy.logged, { food, meal: t.nutrition.meals[selectedMeal] }),
			logged,
		);
	}

	async function quickLog(selection: FoodSelection) {
		if (browserTarget) {
			const quick = resolveQuickSelection(selection);
			if (quick) browserTarget.pick(selection, quick.option, quick.quantity);
			return;
		}
		const sourceKey = selectionSourceKey(selection);
		const quick = resolveQuickSelection(selection);
		if (!quick) return;
		const logged = await write.run(
			t.nutrition.foodBrowser.logFailure,
			(diary) =>
				diary.log(
					{
						...foodSnapshot(selection, quick.option, quick.quantity),
						date,
						meal: selectedMeal,
					},
					{
						sourceKey,
						portion: portionMemoryFor(
							quick.option,
							quick.quantity,
							selection.food.baseUnit,
						),
					},
				),
			sourceKey,
		);
		if (logged) celebrateLogged(sourceKey, selection.food.name[locale], logged);
	}

	/**
	 * A Combo's +: logs every part again at the remembered whole-Combo count.
	 * A Combo that cannot be logged as saved (a part is missing or its Food has
	 * not loaded) opens the Combo log instead, where that gets resolved.
	 */
	async function quickLogCombo(combo: Combo, openCombo: () => void) {
		const sourceKey = comboSourceKey(combo.id);
		const plan = comboLogPlan(combo, {}, personalFoods.find);
		const quantity = shortcuts.comboQuantity(combo.id);
		let entries: ReturnType<typeof comboLogEntries>;
		try {
			if (plan.missing.length) throw new Error("Combo part is missing.");
			entries = comboLogEntries(plan, quantity);
		} catch {
			openCombo();
			return;
		}
		const logged = await write.run(
			t.nutrition.foodBrowser.logFailure,
			(diary) => diary.logCombo(combo, date, selectedMeal, entries, quantity),
			sourceKey,
		);
		if (logged) celebrateLogged(sourceKey, combo.name, logged);
	}

	function rowActions(
		selection: FoodSelection,
		quickPreview: string | undefined,
	): RowAction[] {
		const sourceKey = selectionSourceKey(selection);
		const isFavorite = favoriteKeys.has(sourceKey);
		// Menu order follows the design: log, other portion, favorite, then the
		// food's own edits. Only Favorite is offered on swipe.
		return [
			// Replacing has no quick pick: the portion is always confirmed.
			...(quickPreview && !browserTarget?.replacing
				? [
						{
							key: "log",
							systemImage: "plus" as const,
							label: browserTarget
								? browserTarget.addLabel(quickPreview)
								: fmt(copy.logPortion, { portion: quickPreview }),
							onPress: () => quickLog(selection),
							swipe: false,
						},
					]
				: []),
			{
				key: "portion",
				systemImage: "pencil",
				label: copy.otherPortion,
				onPress: () => void openFood(selection),
				swipe: false,
				dividerAfter: true,
			},
			{
				key: "favorite",
				systemImage: isFavorite ? "star.fill" : "star",
				label: isFavorite ? copy.unfavorite : copy.favorite,
				dividerAfter: true,
				onPress: () => shortcuts.setFavorite(sourceKey, !isFavorite),
			},
			...(selection.kind === "shipped"
				? [
						{
							key: "correct",
							systemImage: "square.and.pencil" as const,
							label: copy.correct,
							onPress: () => startCorrection(selection.food),
							swipe: false,
						},
					]
				: [
						{
							key: "edit",
							systemImage: "square.and.pencil" as const,
							label: copy.edit,
							onPress: () => setEditingFood(selection.food),
							swipe: false,
						},
						{
							key: "delete",
							systemImage: "trash" as const,
							label: copy.delete,
							destructive: true,
							onPress: () => void deletePersonalFood(selection.food),
							swipe: false,
						},
					]),
		];
	}

	if (scanning) {
		return (
			<Modal
				visible
				presentationStyle="fullScreen"
				animationType={modalAnimation(reduceMotion, "slide")}
				onRequestClose={() => setScanning(false)}
			>
				<BarcodeScanner
					onScanned={handleBarcodeScanned}
					onCancel={() => {
						setScanning(false);
						setBarcodeStatus(undefined);
					}}
					status={barcodeStatus}
				/>
			</Modal>
		);
	}

	let editor = null;
	if (reviewingImport) {
		editor = (
			<PersonalFoodEditor
				seed={reviewingImport}
				reviewNotice={{
					title: t.nutrition.foodImport.reviewTitle,
					attribution: reviewingImport.provenance.attribution,
				}}
				onCancel={() => setReviewingImport(undefined)}
				onSaved={(food) => {
					setReviewingImport(undefined);
					showSavedFood(food);
				}}
			/>
		);
	}

	if (creatingFood || editingFood || forkDraft) {
		editor = (
			<PersonalFoodEditor
				food={editingFood}
				seed={forkDraft ?? newFoodSeed}
				scanLabelOnOpen={scanLabelOnOpen}
				defaultClassification={filter === "recipes" ? "recipe" : "ordinary"}
				onCreateKindChange={
					// Only a new food offers the segment; a correction or an edit does not.
					editingFood || forkDraft
						? undefined
						: (kind, seed) => {
								if (kind !== "oneOff") return;
								authoringIntent.request("oneOff", seed);
								closeEditor();
								router.push({
									pathname: "/nutrition-one-off",
									params: { date, meal: selectedMeal },
								});
							}
				}
				onCancel={closeEditor}
				onSaved={(food) => {
					closeEditor();
					showSavedFood(food);
				}}
			/>
		);
	}

	const servingSheet =
		selectedFood && !editor ? (
			<LogFoodAmountSheet
				key={`${selectedFood.kind}:${selectedFood.food.id}`}
				selection={selectedFood}
				meal={selectedMeal}
				date={date}
				onBack={() => {
					if (!servingPendingRef.current) setSelectedFood(undefined);
				}}
				onPendingChange={(pending) => {
					servingPendingRef.current = pending;
					setServingPending(pending);
				}}
				onLogged={(outcome) => {
					if (outcome === "close") {
						onClose();
						return;
					}
					// The meal summary's count and kcal moving is the feedback.
					setSelectedFood(undefined);
				}}
				onEdit={
					selectedFood.kind === "personal"
						? () => setEditingFood(selectedFood.food)
						: undefined
				}
				onCorrect={
					selectedFood.kind === "shipped" && !supplementary.loading
						? () => {
								setForkDraft(
									correctionDraft(selectedFood.food, supplementary.servings),
								);
								setSelectedFood(undefined);
							}
						: undefined
				}
				onDelete={
					selectedFood.kind === "personal"
						? () => void deletePersonalFood(selectedFood.food)
						: undefined
				}
				pick={
					browserTarget
						? {
								...browserTarget.sheet,
								onPick: async (serving, quantity) => {
									if (await browserTarget.pick(selectedFood, serving, quantity))
										setSelectedFood(undefined);
								},
							}
						: undefined
				}
			/>
		) : null;

	const menu: LogFoodMenuProps = {
		label: copy.moreActions,
		closeLabel: copy.closeMenu,
		logOnceLabel: copy.logOnce,
		newFoodLabel: copy.newPersonalFood,
		newRecipeLabel: copy.newRecipe,
		saveAsNoteLabel: t.nutrition.drafts.saveAsNote,
		canSaveAsNote: !draftId && hasQuery,
		onLogOnce: () =>
			router.push({
				pathname: "/nutrition-one-off",
				params: { date, meal: selectedMeal },
			}),
		onNewFood: () => setCreatingFood(true),
		onNewRecipe: () => {
			setFilter("recipes");
			setCreatingFood(true);
		},
		onSaveAsNote: saveAsNote,
	};
	// The search text (or the note being processed) goes along as the description.
	const describe = () =>
		router.push({
			pathname: "/nutrition-assistance",
			params: {
				date,
				meal: selectedMeal,
				from: "food",
				...(query.trim() ? { text: query.trim() } : {}),
				...(draftId ? { draftId } : {}),
			},
		});
	const listHeading = hasSearch
		? {
				title:
					browserTarget?.resultsTitle ??
					(searchQuery !== query
						? fmt(copy.resultsFor, { query: searchQuery.trim() })
						: copy.results),
				detail: items.length ? String(items.length) : undefined,
			}
		: filter === "pool" && !browserTarget
			? {
					title: fmt(copy.forMeal, {
						meal: mealName.toLocaleLowerCase(locale),
					}),
					detail: copy.forMealHint,
				}
			: undefined;

	return (
		<>
			<DatePickerSheet
				visible={showCalendar}
				date={date}
				today={today}
				title={copy.chooseDate}
				todayLabel={copy.today}
				doneLabel={copy.doneChoosingDate}
				closeLabel={copy.closeMenu}
				onSelect={(next) => {
					changeDate(next);
					setShowCalendar(false);
				}}
				onClose={() => setShowCalendar(false)}
			/>
			{browserTarget ? (
				<LogFoodTargetHeader
					title={browserTarget.title}
					subtitle={browserTarget.subtitle}
					doneLabel={browserTarget.doneLabel}
					onDone={onClose}
				/>
			) : (
				<Stack.Screen
					options={{
						title: mealName,
						headerTitle: () => (
							<NutritionDestinationMenu {...destination.menu} />
						),
						// The calendar stays the one direct route to the day.
						headerRight: () => (
							<Pressable
								accessibilityRole="button"
								accessibilityLabel={copy.chooseDate}
								accessibilityValue={{ text: formatLongDate(date, locale) }}
								onPress={() => setShowCalendar(true)}
								style={styles.headerButton}
							>
								<SymbolView
									name={{
										ios: "calendar",
										android: "calendar_month",
										web: "calendar_month",
									}}
									size={20}
									tintColor={colors.accentInk}
								/>
							</Pressable>
						),
					}}
				/>
			)}
			{bottomToolbar ? (
				<LogFoodToolbar
					searchRef={searchBarRef}
					placeholder={copy.search}
					scanLabel={copy.scanBarcode}
					describeLabel={copy.aiSearch}
					menu={browserTarget ? undefined : menu}
					onChangeQuery={setQuery}
					onSubmit={off.commit}
					onScan={() => setScanning(true)}
					onDescribe={browserTarget ? undefined : () => describe()}
				/>
			) : null}
			{editor || afterEditor ? (
				<PageSheet
					visible={Boolean(editor)}
					onClose={() => {
						setReviewingImport(undefined);
						closeEditor();
					}}
					onDismissed={() => {
						if (!afterEditor) return;
						setSelectedFood({ kind: "personal", food: afterEditor });
						setAfterEditor(undefined);
					}}
				>
					{editor}
				</PageSheet>
			) : null}
			<Modal
				visible={Boolean(servingSheet)}
				presentationStyle="formSheet"
				animationType={modalAnimation(reduceMotion, "slide")}
				allowSwipeDismissal={!servingPending}
				onRequestClose={() => {
					if (servingPendingRef.current) return;
					setSelectedFood(undefined);
				}}
			>
				{servingSheet}
			</Modal>
			<LogFoodBarcodeSheet
				barcode={unknownBarcode}
				copy={copy}
				closeLabel={copy.closeMenu}
				onClose={() => setUnknownBarcode(undefined)}
				onCreate={() => {
					const barcode = unknownBarcode;
					setUnknownBarcode(undefined);
					createFood("", barcode);
				}}
				onScanLabel={() => {
					const barcode = unknownBarcode;
					setUnknownBarcode(undefined);
					createFood("", barcode, true);
				}}
				onSearchByName={() => {
					setLinkingBarcode(unknownBarcode);
					setUnknownBarcode(undefined);
					if (bottomToolbar) searchBarRef.current?.focus();
					else searchInputRef.current?.focus();
				}}
				onRescan={() => {
					setUnknownBarcode(undefined);
					setScanning(true);
				}}
			/>
			<FlatList
				onEndReached={() => {
					personalFoods.loadMore();
					if (!personalFoods.loading && (query.trim() || filter === "all"))
						setCataloguePage((current) => ({
							query,
							limit: Math.min(
								(current.query === query ? current.limit : 100) + 100,
								2328,
							),
						}));
				}}
				onEndReachedThreshold={0.5}
				data={items}
				testID="log-food-results"
				style={styles.root}
				contentInsetAdjustmentBehavior="automatic"
				keyboardDismissMode="interactive"
				keyboardShouldPersistTaps="handled"
				contentContainerStyle={[
					styles.content,
					bottomToolbar && styles.contentAboveFloatingSearch,
					// No + rests under the tray either (APP-56).
					floatingTray && {
						paddingBottom:
							styles.contentAboveFloatingSearch.paddingBottom +
							trayHeight +
							TYPED_TRAY_GAP,
					},
				]}
				onScrollBeginDrag={() => setDragging(true)}
				onScrollEndDrag={() => setDragging(false)}
				keyExtractor={logFoodItemKey}
				ListHeaderComponent={
					<View style={styles.headerContent}>
						{bottomToolbar && hasQuery && !draftId && !browserTarget ? (
							<Pressable
								accessibilityRole="button"
								disabled={write.isPending(NOTE_WRITE)}
								onPress={saveAsNote}
								style={styles.noteAction}
							>
								<AppText style={styles.accent}>
									{t.nutrition.drafts.saveAsNote}
								</AppText>
							</Pressable>
						) : null}
						{bottomToolbar ? null : (
							<LogFoodFindControls
								inputRef={searchInputRef}
								query={query}
								placeholder={copy.search}
								scanLabel={copy.scanBarcode}
								describeLabel={copy.aiSearch}
								menu={browserTarget ? undefined : menu}
								onChangeQuery={setQuery}
								onSubmit={off.commit}
								onScan={() => setScanning(true)}
								onDescribe={browserTarget ? undefined : () => describe()}
							/>
						)}
						{!bottomToolbar && trayContent ? (
							<View style={styles.inlineTray}>
								<LogFoodTypedTray content={trayContent} onPress={reviewTyped} />
							</View>
						) : null}
						<ScrollView
							horizontal
							showsHorizontalScrollIndicator={false}
							contentContainerStyle={styles.chipList}
						>
							{SCOPE_CHIPS.filter(
								({ scope }) => !browserTarget || scope !== "combos",
							).map(({ scope, copyKey }) => (
								<NutritionScopeChip
									key={scope}
									label={copy[copyKey]}
									selected={filter === scope}
									onPress={() => setFilter(scope)}
								/>
							))}
						</ScrollView>
						{browserTarget ? null : (
							<LogFoodMealSummary
								label={[
									mealName,
									plural(locale, mealEntries.length, copy.items),
									energyLabel(mealEntries),
								]
									.filter(Boolean)
									.join(" · ")}
								expandLabel={mealOpen ? copy.collapseMeal : copy.expandMeal}
								hint={copy.mealHint}
								open={mealOpen}
								entries={mealEntries}
								flashKey={mealFlash}
								locale={locale}
								editLabel={t.nutrition.entryActions.edit}
								deleteLabel={t.nutrition.entryActions.delete}
								closeMenuLabel={copy.closeMenu}
								onToggle={() => setMealOpen((open) => !open)}
								onOpenEntry={(entry) =>
									router.push({
										pathname: "/nutrition-entry",
										params: { id: entry.id, date, meal: selectedMeal },
									})
								}
								onDeleteEntry={(entry) =>
									void deleteEntry({ entry, meal: selectedMeal, date })
								}
							/>
						)}
						{browserTarget?.was ? (
							<LogFoodReplacedPart
								name={browserTarget.was.name}
								detail={browserTarget.was.detail}
								missing={browserTarget.was.missing}
							/>
						) : null}
						{linkingBarcode ? (
							<View style={styles.linking} accessibilityLiveRegion="polite">
								<AppText variant="caption" style={styles.flex}>
									{fmt(copy.barcodeLinking, { barcode: linkingBarcode })}
								</AppText>
								<Pressable
									accessibilityRole="button"
									onPress={() => setLinkingBarcode(undefined)}
									style={styles.linkingStop}
								>
									<AppText style={styles.accent}>
										{copy.barcodeLinkingStop}
									</AppText>
								</Pressable>
							</View>
						) : null}
						{/* Above the results, so a long list cannot hide it; the empty
						    card offers the same when nothing shows at all. */}
						{hasQuery &&
						settled &&
						!browserTarget &&
						!trayContent &&
						(items.length > 0 || offAnswering) ? (
							<LogFoodDescribeRow
								query={query}
								copy={copy}
								onPress={describe}
							/>
						) : null}
						{items.length && listHeading ? (
							<LogFoodSectionHeader
								title={listHeading.title}
								detail={listHeading.detail}
							/>
						) : null}
						{!items.length && hasSearch && offAnswering ? (
							<AppText variant="caption" style={styles.localNone}>
								{fmt(copy.localNone, { query: searchQuery.trim() })}
							</AppText>
						) : null}
					</View>
				}
				ListEmptyComponent={
					!settled ? (
						<View style={styles.loading}>
							<SkeletonGroup label={copy.loadingFoods}>
								<SkeletonBlock height={52} />
								<SkeletonBlock height={52} />
								<SkeletonBlock height={52} />
							</SkeletonGroup>
						</View>
					) : hasSearch && offAnswering ? undefined : (
						<LogFoodEmptyState
							tab={filter}
							query={searchQuery}
							copy={copy}
							offPending={off.state.kind === "waiting"}
							onSearchOnline={off.commit}
							onCreateFood={(name) => createFood(name)}
							onDescribe={browserTarget ? undefined : describe}
						/>
					)
				}
				ListFooterComponent={
					<View>
						{/* With no local results the empty card already offers the
						    search, so the section's own manual row would repeat it. */}
						{hasSearch && (items.length > 0 || off.state.kind !== "waiting") ? (
							<LogFoodOffSection
								state={off.state}
								query={searchQuery}
								copy={copy}
								messages={t.nutrition}
								locale={locale}
								offline={offline}
								onCommit={off.commit}
								onReview={(draft) => void reviewOffResult(draft)}
								onScan={() => setScanning(true)}
							/>
						) : null}
						{browserTarget ? (
							<AppText variant="caption" style={styles.poolNote}>
								{browserTarget.hint}
							</AppText>
						) : null}
						<AppText variant="caption" style={styles.poolNote}>
							{fmt(copy.poolNote, {
								count: catalogueSize.toLocaleString(locale),
							})}
						</AppText>
					</View>
				}
				renderItem={({ item, index }) => {
					const position: FoodRowPosition =
						items.length === 1
							? "only"
							: index === 0
								? "first"
								: index === items.length - 1
									? "last"
									: "middle";
					if (item.kind === "combo") {
						const comboKey = `combo:${item.combo.id}`;
						const quantity = shortcuts.comboQuantity(item.combo.id);
						// What the + logs: current Food figures, not the saved snapshots.
						const perCombo = comboPlanEnergy(
							comboLogPlan(item.combo, {}, personalFoods.find),
						);
						const energy =
							perCombo === undefined
								? undefined
								: Math.round(perCombo * quantity);
						const openCombo = () =>
							router.push({
								pathname: "/nutrition-combo-log",
								params: {
									date,
									meal: selectedMeal,
									comboId: item.combo.id,
								},
							});
						return (
							<LogFoodComboRow
								name={item.combo.name}
								caption={plural(
									locale,
									item.combo.parts.length,
									copy.comboParts,
								)}
								energy={energy === undefined ? undefined : `${energy} kcal`}
								portion={
									quantity === 1
										? copy.wholeCombo
										: fmt(copy.wholeCombos, {
												count: localizeDecimal(String(quantity), locale),
											})
								}
								position={position}
								detailLabel={fmt(copy.comboDetail, { combo: item.combo.name })}
								onDetail={openCombo}
								logLabel={copy.log}
								logging={write.isPending(comboKey)}
								justLogged={justLogged.has(comboKey)}
								onLog={() => quickLogCombo(item.combo, openCombo)}
							/>
						);
					}
					const sourceKey = selectionSourceKey(item.selection);
					const quickSelection = resolveQuickSelection(item.selection);
					const quickPreview = quickSelection
						? servingPreview(
								item.selection,
								quickSelection.option,
								quickSelection.quantity,
								locale,
							)
						: undefined;
					const quickKcal = quickPreview
						? quickEnergyAmount(quickPreview)
						: undefined;
					// With a query the caption adds the per-100 figure, so search
					// results can be compared; the pool keeps just why it is there.
					const caption = hasSearch
						? `${item.caption} · ${compactEnergyPer100(item.selection.food, copy.servingWord)}`
						: item.caption;
					return (
						<LogFoodRow
							selection={item.selection}
							caption={caption}
							locale={locale}
							position={position}
							quickLabel={
								browserTarget
									? browserTarget.addLabel(item.selection.food.name[locale])
									: fmt(copy.quickLog, {
											food: item.selection.food.name[locale],
										})
							}
							quickValue={quickKcal ? `${quickKcal} kcal` : undefined}
							quickPortion={quickPreview?.label}
							quickLogging={write.isPending(sourceKey)}
							justLogged={justLogged.has(sourceKey)}
							actions={rowActions(
								item.selection,
								quickPreview
									? quickKcal
										? `${quickPreview.label}, ${quickKcal} kcal`
										: quickPreview.label
									: undefined,
							)}
							closeMenuLabel={copy.closeMenu}
							onPress={() => void openFood(item.selection)}
							onQuickLog={
								browserTarget?.replacing
									? undefined
									: () => quickLog(item.selection)
							}
						/>
					);
				}}
			/>
			{floatingTray && trayContent ? (
				<LogFoodFloatingTypedTray
					content={trayContent}
					onPress={reviewTyped}
					hidden={dragging}
					onLayout={(event) => setTrayHeight(event.nativeEvent.layout.height)}
				/>
			) : null}
		</>
	);
}

const createStyles = (colors: Tokens) =>
	StyleSheet.create({
		root: { flex: 1, backgroundColor: colors.bg },
		content: { paddingTop: 10, paddingBottom: 40 },
		contentAboveFloatingSearch: {
			paddingBottom: 40 + FLOATING_SEARCH_CLEARANCE,
		},
		flex: { flex: 1 },
		inlineTray: { paddingHorizontal: spacing.md },
		headerContent: { gap: 12, paddingBottom: spacing.xs },
		// The list content is full-bleed for the chip strip, so the note action
		// carries the chips' leading inset itself.
		noteAction: {
			minHeight: 44,
			justifyContent: "center",
			alignSelf: "flex-start",
			paddingHorizontal: spacing.md,
		},
		headerButton: {
			minHeight: 44,
			justifyContent: "center",
			paddingHorizontal: spacing.sm,
		},
		chipList: {
			flexDirection: "row",
			gap: spacing.sm,
			paddingHorizontal: spacing.md,
		},
		linking: {
			flexDirection: "row",
			alignItems: "center",
			gap: spacing.sm,
			marginHorizontal: spacing.md,
			paddingLeft: spacing.md,
			borderRadius: radius.lg,
			backgroundColor: colors.accentDim,
		},
		linkingStop: {
			minHeight: 44,
			justifyContent: "center",
			paddingHorizontal: spacing.md,
		},
		accent: { color: colors.accentInk, fontWeight: "600" },
		localNone: { paddingHorizontal: spacing.md },
		loading: { gap: spacing.sm, paddingHorizontal: spacing.md },
		// Design `.sec-f`, centred under the list.
		poolNote: {
			marginHorizontal: 20,
			marginTop: 10,
			paddingBottom: 14,
			textAlign: "center",
		},
	});
