import {
	activeTypedName,
	isTypedList,
	type Locale,
	type PersonalFood,
	parseTypedText,
	roundForDisplay,
} from "@foundry/core";
import { shippedLibrary } from "@foundry/core/shipped-foods";
import { useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { fmt, type Messages } from "../../../i18n";
import { buildAssistanceFoodCatalog } from "../assistance/assistance-foods";
import {
	recogniseTypedText,
	type TypedRecognition,
} from "../assistance/typed-recognition";
import { isUncertain, reviewTotals } from "../nutrition-ai";
import type { TypedTrayContent } from "./components/log-food-typed-tray";

/** The tray settles after this long without typing (design: ~300 ms). */
export const TYPED_TRAY_SETTLE_MS = 300;
/** A trailing part this short is still being typed: keep the last counts. */
const UNFINISHED = 3;

/**
 * What Log food searches: the active part of a typed list ("2 eieren, 150 g
 * kwark, pes" searches "pes"), or the whole query when it is one food.
 */
export function typedSearchQuery(query: string): string {
	return isTypedList(parseTypedText(query)) ? activeTypedName(query) : query;
}

function trayContent(
	recognition: TypedRecognition,
	locale: Locale,
	copy: Messages["nutrition"]["logFood"],
): TypedTrayContent {
	const recognised = recognition.items.length;
	const unmatched = recognition.unmatched.length;
	if (!recognised)
		return {
			recognised: copy.typedNone,
			detail: copy.typedNoneAction,
			action: copy.typedReview,
			accessibilityLabel: `${copy.typedNone}, ${copy.typedNoneAction}`,
			accessibilityHint: copy.typedHint,
		};
	const kcal = roundForDisplay(
		"energy",
		reviewTotals(recognition.items).energy.amount,
	);
	const approximate = recognition.items.some(isUncertain);
	const names = recognition.items
		.map((item) => item.food?.name[locale] ?? item.described)
		.join(", ");
	const counts = [
		fmt(copy.typedCounts, { recognised: String(recognised) }),
		...(unmatched
			? [fmt(copy.typedUnmatched, { count: String(unmatched) })]
			: []),
	];
	return {
		recognised: counts[0] as string,
		unmatched: counts[1],
		detail: `${names} · ${approximate ? "~" : ""}${kcal} kcal`,
		action: copy.typedReview,
		accessibilityLabel: fmt(copy.typedLabel, {
			counts: counts.join(", "),
			kcal: String(kcal),
		}),
		accessibilityHint: copy.typedHint,
	};
}

/**
 * The Log food tray's state (APP-626): the search text recognised on the
 * phone, settled after a pause, with no AI. Shown for a list only, and never
 * in a target mode or while linking a barcode.
 */
export function useTypedTray({
	query,
	enabled,
	locale,
	personalFoods,
	copy,
}: {
	query: string;
	enabled: boolean;
	locale: Locale;
	personalFoods: () => readonly PersonalFood[];
	copy: Messages["nutrition"]["logFood"];
}) {
	const [settled, setSettled] = useState(query);
	useEffect(() => {
		const timer = setTimeout(() => setSettled(query), TYPED_TRAY_SETTLE_MS);
		return () => clearTimeout(timer);
	}, [query]);
	// The shipped side is the same for every keystroke: build it once.
	const shipped = useMemo(
		() => buildAssistanceFoodCatalog(shippedLibrary().active, []),
		[],
	);
	const last = useRef<TypedRecognition | undefined>(undefined);
	const text = query.trim() ? settled : "";
	// personalFoods reads the live cache; the text decides when to read it.
	// biome-ignore lint/correctness/useExhaustiveDependencies: see above
	const recognition = useMemo(() => {
		if (!enabled || !text.trim()) return undefined;
		const result = recogniseTypedText(
			text,
			[...buildAssistanceFoodCatalog([], personalFoods()), ...shipped],
			locale,
		);
		if (!result.list) return undefined;
		// "…, p": still typing that part, so the counts stay as they were.
		const trailing = activeTypedName(text);
		const unfinished =
			trailing.length > 0 &&
			trailing.length < UNFINISHED &&
			result.unmatched.at(-1)?.name === trailing;
		return unfinished && last.current ? last.current : result;
	}, [enabled, text, locale, shipped]);
	last.current = recognition;
	const content = recognition
		? trayContent(recognition, locale, copy)
		: undefined;
	// Announce settled counts, never each keystroke.
	const announced = useRef<string | undefined>(undefined);
	useEffect(() => {
		const label = content?.accessibilityLabel;
		if (label && announced.current && label !== announced.current)
			AccessibilityInfo.announceForAccessibility(label);
		announced.current = label;
	}, [content?.accessibilityLabel]);
	// Cleared or cancelled search removes it at once, without waiting to settle.
	const visible = Boolean(content && query.trim());
	return {
		content: visible ? content : undefined,
		/** The settled text the tray describes: what the review is opened with. */
		text,
	};
}
