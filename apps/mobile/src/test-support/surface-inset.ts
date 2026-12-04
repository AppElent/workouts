import { StyleSheet, type ViewStyle } from "react-native";
import type { TestInstance } from "test-renderer";

type Inset = ViewStyle & { paddingStart?: number; marginStart?: number };

const leadingPadding = (style: Inset) =>
	Number(
		style.paddingStart ??
			style.paddingLeft ??
			style.paddingHorizontal ??
			style.padding ??
			0,
	);
const leadingMargin = (style: Inset) =>
	Number(
		style.marginStart ??
			style.marginLeft ??
			style.marginHorizontal ??
			style.margin ??
			0,
	);

const paints = (style: Inset) =>
	style.backgroundColor !== undefined &&
	style.backgroundColor !== "transparent";

/**
 * How far a text sits from the leading edge of the surface it is drawn on:
 * the padding and margins of the host views between the text and the nearest
 * ancestor that paints a background (a card, a grouped section, the screen),
 * plus that surface's own padding. Jest draws no layout, so this reads the
 * styles that would produce it (APP-1228).
 */
export function leadingInset(text: TestInstance): number {
	let inset = 0;
	let node: TestInstance | null = text;
	while (node) {
		// Every node is a host element; the root container has an empty type.
		if (node.type !== "") {
			const style = (StyleSheet.flatten(node.props.style) ?? {}) as Inset;
			if (node !== text && paints(style)) return inset + leadingPadding(style);
			inset += leadingPadding(style) + leadingMargin(style);
		}
		node = node.parent;
	}
	return inset;
}
