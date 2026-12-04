/**
 * The pieces every screen reaches for: a card, a chip, a stat box, an eyebrow,
 * and the coloured tile that stands in for an activity type's icon.
 *
 * Deliberately small. `button.tsx`, `screen.tsx` and `text.tsx` are the load-
 * bearing primitives; these are the recurring compositions on top of them, kept
 * here only so seven screens don't each grow their own card.
 */
import { SymbolView } from "expo-symbols";
import type { ComponentProps, ReactNode } from "react";
import { Pressable, StyleSheet, View, type ViewStyle } from "react-native";
import {
	metrics,
	type SportKey,
	type Tokens,
	type,
	useSportColors,
	useSportMeta,
	useThemedStyles,
	useTokens,
} from "../theme";
import { AppText } from "./text";

export function Card({
	children,
	style,
}: {
	children: ReactNode;
	style?: ViewStyle;
}) {
	const styles = useThemedStyles(createStyles);
	return <View style={[styles.card, style]}>{children}</View>;
}

export function Chip({
	label,
	active,
	color,
	onPress,
}: {
	label: string;
	active?: boolean;
	color?: string;
	/** Makes the chip a selectable button rather than a static tag. */
	onPress?: () => void;
}) {
	const colors = useTokens();
	const styles = useThemedStyles(createStyles);
	const chip = (
		<View
			style={[
				styles.chip,
				active
					? { backgroundColor: colors.accentFill }
					: { backgroundColor: colors.surface2 },
			]}
		>
			<AppText
				style={{
					...type.caption,
					fontWeight: "700",
					color: active ? colors.onAccent : (color ?? colors.textMuted),
				}}
			>
				{label}
			</AppText>
		</View>
	);
	if (!onPress) return chip;
	return (
		<Pressable
			onPress={onPress}
			accessibilityRole="button"
			accessibilityState={{ selected: Boolean(active) }}
			hitSlop={8}
		>
			{chip}
		</Pressable>
	);
}

export function SportIcon({
	sport,
	size = 34,
}: {
	sport: SportKey;
	size?: number;
}) {
	const sportMeta = useSportMeta();
	const styles = useThemedStyles(createStyles);
	const meta = sportMeta[sport];
	const { color, dim } = useSportColors(sport);
	return (
		<View
			style={[
				styles.sportIcon,
				{
					width: size,
					height: size,
					borderRadius: size * 0.32,
					backgroundColor: dim,
				},
			]}
		>
			<SymbolView
				name={meta.symbol as ComponentProps<typeof SymbolView>["name"]}
				testID="sport-icon-symbol"
				size={size * 0.52}
				weight="semibold"
				tintColor={color}
				fallback={
					<AppText style={{ color, fontWeight: "800", fontSize: size * 0.4 }}>
						{meta.glyph}
					</AppText>
				}
			/>
		</View>
	);
}

export function StatBox({
	value,
	unit,
	label,
	color,
}: {
	value: string;
	unit?: string;
	label: string;
	color?: string;
}) {
	const colors = useTokens();
	const styles = useThemedStyles(createStyles);
	return (
		<View style={styles.statBox}>
			<AppText
				numberOfLines={1}
				adjustsFontSizeToFit
				minimumFontScale={0.7}
				style={{
					...type.stat,
					color: color ?? colors.text,
				}}
			>
				{value}
				{unit ? (
					<AppText
						style={{
							...type.caption,
							fontWeight: "700",
							color: colors.textMuted,
						}}
					>
						{" "}
						{unit}
					</AppText>
				) : null}
			</AppText>
			<AppText
				style={{
					...type.micro,
					fontWeight: "800",
					letterSpacing: 0.6,
					textTransform: "uppercase",
					color: colors.textMuted,
				}}
			>
				{label}
			</AppText>
		</View>
	);
}

export function Eyebrow({ children }: { children: ReactNode }) {
	const colors = useTokens();
	return (
		<AppText
			style={{
				...type.eyebrow,
				color: colors.textMuted,
			}}
		>
			{children}
		</AppText>
	);
}

const createStyles = (colors: Tokens) =>
	StyleSheet.create({
		card: {
			backgroundColor: colors.surface,
			borderColor: colors.border,
			borderWidth: 1,
			borderRadius: 18,
			padding: metrics.cardInset,
		},
		chip: {
			height: 34,
			paddingHorizontal: 14,
			borderRadius: 9999,
			alignItems: "center",
			justifyContent: "center",
		},
		sportIcon: { alignItems: "center", justifyContent: "center" },
		statBox: {
			flex: 1,
			backgroundColor: colors.surface,
			borderRadius: 16,
			paddingVertical: 15,
			paddingHorizontal: 13,
			gap: 4,
		},
	});
