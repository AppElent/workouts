import { useEffect, useState } from "react";
import {
	Keyboard,
	type LayoutChangeEvent,
	Platform,
	Pressable,
	StyleSheet,
	useWindowDimensions,
	View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
	radius,
	spacing,
	type Tokens,
	type,
	useThemedStyles,
} from "../../../../theme";
import { AppText } from "../../../../ui/text";
import { NutritionKeyboardOverlay } from "../../components/nutrition-keyboard-overlay";

/** The design's gap between the tray and the field or toolbar below it. */
export const TYPED_TRAY_GAP = 8;
/** iOS 26: the floating search field's height above the keyboard or toolbar. */
const FLOATING_FIELD = 58;
/** At this text size line 2 drops and "Controleer ›" wraps under line 1. */
const LARGE_TEXT = 1.35;

export type TypedTrayContent = {
	/** "3 herkend" */
	readonly recognised: string;
	/** "1 niet herkend", shown in warn with a dashed ring; absent when none. */
	readonly unmatched?: string;
	/** "Ei, Kwark · ~291 kcal" */
	readonly detail?: string;
	readonly action: string;
	readonly accessibilityLabel: string;
	readonly accessibilityHint: string;
};

/**
 * The typed-lines tray (APP-626, `T-tray`): one button that says what the
 * phone recognised in the search text and opens the review. It never logs.
 */
export function LogFoodTypedTray({
	content,
	onPress,
	onLayout,
}: {
	content: TypedTrayContent;
	onPress: () => void;
	onLayout?: (event: LayoutChangeEvent) => void;
}) {
	const styles = useThemedStyles(createStyles);
	const { fontScale } = useWindowDimensions();
	const large = fontScale >= LARGE_TEXT;
	const action = (
		<AppText style={styles.action} numberOfLines={1}>
			{content.action} ›
		</AppText>
	);
	return (
		<Pressable
			testID="log-food-typed-tray"
			accessibilityRole="button"
			accessibilityLabel={content.accessibilityLabel}
			accessibilityHint={content.accessibilityHint}
			onPress={onPress}
			onLayout={onLayout}
			style={({ pressed }) => [
				styles.tray,
				large && styles.trayLarge,
				pressed && styles.pressed,
			]}
		>
			<View style={styles.text}>
				<View style={styles.counts}>
					<AppText style={styles.line1}>{content.recognised}</AppText>
					{content.unmatched ? (
						<>
							<AppText style={styles.dot}>·</AppText>
							<View style={styles.unmatched}>
								<View style={styles.ring} />
								<AppText style={[styles.line1, styles.warn]}>
									{content.unmatched}
								</AppText>
							</View>
						</>
					) : null}
				</View>
				{content.detail && !large ? (
					<AppText variant="caption" numberOfLines={1}>
						{content.detail}
					</AppText>
				) : null}
				{large ? action : null}
			</View>
			{large ? null : action}
		</Pressable>
	);
}

function useKeyboardOpen() {
	const [open, setOpen] = useState(() => Keyboard.isVisible());
	useEffect(() => {
		const show = Keyboard.addListener(
			Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
			() => setOpen(true),
		);
		const hide = Keyboard.addListener(
			Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide",
			() => setOpen(false),
		);
		return () => {
			show.remove();
			hide.remove();
		};
	}, []);
	return open;
}

/**
 * iOS 26+: the native search field floats above the keyboard, so the tray
 * rides the keyboard too, just above the field. With the keyboard closed it
 * sits above the bottom toolbar, inside the safe area.
 */
export function LogFoodFloatingTypedTray(props: {
	content: TypedTrayContent;
	onPress: () => void;
	onLayout?: (event: LayoutChangeEvent) => void;
	/** Hidden while the list is dragged, so it never fights the keyboard drag. */
	hidden?: boolean;
}) {
	const insets = useSafeAreaInsets();
	const keyboardOpen = useKeyboardOpen();
	const bottom =
		FLOATING_FIELD + TYPED_TRAY_GAP + (keyboardOpen ? 0 : insets.bottom);
	return (
		<NutritionKeyboardOverlay>
			<View
				pointerEvents={props.hidden ? "none" : "box-none"}
				style={{
					paddingHorizontal: spacing.md,
					paddingBottom: bottom,
					opacity: props.hidden ? 0 : 1,
				}}
			>
				<LogFoodTypedTray {...props} />
			</View>
		</NutritionKeyboardOverlay>
	);
}

const createStyles = (colors: Tokens) =>
	StyleSheet.create({
		tray: {
			minHeight: 52,
			flexDirection: "row",
			alignItems: "center",
			gap: 10,
			paddingLeft: 14,
			paddingRight: 12,
			paddingVertical: 6,
			borderRadius: radius.lg,
			borderWidth: 1,
			borderColor: colors.borderStrong,
			backgroundColor: colors.surface,
		},
		trayLarge: { alignItems: "flex-start", paddingVertical: spacing.sm },
		pressed: { backgroundColor: colors.surface2 },
		text: { flex: 1, gap: 2 },
		counts: {
			flexDirection: "row",
			flexWrap: "wrap",
			alignItems: "center",
			gap: 6,
		},
		line1: { ...type.body, fontWeight: "600", color: colors.text },
		dot: { ...type.body, color: colors.textFaint },
		unmatched: { flexDirection: "row", alignItems: "center", gap: 4 },
		ring: {
			width: 12,
			height: 12,
			borderRadius: 6,
			borderWidth: 1.6,
			borderStyle: "dashed",
			borderColor: colors.warn,
		},
		warn: { color: colors.warn },
		action: { ...type.body, fontWeight: "600", color: colors.accentInk },
	});
