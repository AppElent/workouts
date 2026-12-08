/**
 * A horizontal row of chips that shows it scrolls: while more chips sit past
 * the trailing edge, that edge fades into the background (APP-1223).
 */
import { LinearGradient } from "expo-linear-gradient";
import { type ReactNode, useState } from "react";
import {
	type NativeScrollEvent,
	type NativeSyntheticEvent,
	ScrollView,
	type StyleProp,
	StyleSheet,
	View,
	type ViewStyle,
} from "react-native";

const FADE_WIDTH = 32;
/** Within this many points of the end, nothing is left to hint at. */
const END_SLACK = 4;

export function FadeScrollRow({
	children,
	fadeColor,
	style,
	contentContainerStyle,
	keyboardShouldPersistTaps,
	testID,
}: {
	children: ReactNode;
	/** The background the row sits on; the fade ends in it. */
	fadeColor: string;
	style?: StyleProp<ViewStyle>;
	contentContainerStyle?: StyleProp<ViewStyle>;
	keyboardShouldPersistTaps?: "always" | "never" | "handled";
	testID?: string;
}) {
	const [width, setWidth] = useState(0);
	const [contentWidth, setContentWidth] = useState(0);
	const [offset, setOffset] = useState(0);
	const more = contentWidth - width - offset > END_SLACK;
	return (
		<View style={style}>
			<ScrollView
				horizontal
				showsHorizontalScrollIndicator={false}
				keyboardShouldPersistTaps={keyboardShouldPersistTaps}
				contentContainerStyle={contentContainerStyle}
				onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
				onContentSizeChange={(contentW) => setContentWidth(contentW)}
				onScroll={(event: NativeSyntheticEvent<NativeScrollEvent>) =>
					setOffset(event.nativeEvent.contentOffset.x)
				}
				scrollEventThrottle={32}
				testID={testID}
			>
				{children}
			</ScrollView>
			{more ? (
				<LinearGradient
					pointerEvents="none"
					colors={[`${fadeColor}00`, fadeColor]}
					start={{ x: 0, y: 0.5 }}
					end={{ x: 1, y: 0.5 }}
					style={styles.fade}
					testID={testID ? `${testID}-fade` : undefined}
				/>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	fade: {
		position: "absolute",
		top: 0,
		right: 0,
		bottom: 0,
		width: FADE_WIDTH,
	},
});
