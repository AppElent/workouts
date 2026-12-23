import { useState } from "react";
import { type LayoutChangeEvent, View } from "react-native";
import Svg, { Circle, Polyline } from "react-native-svg";
import { useTokens } from "../../../theme";

const PAD = 4;

/**
 * A neutral line scaled to its own range, the latest point marked (the
 * overview's lifts and weight). Plain data under the accent rule, so it draws
 * in `textMuted` with the last point in `text`. Hidden from a screen reader:
 * the row around it speaks the numbers.
 */
export function Sparkline({
	values,
	height,
	width,
}: {
	values: readonly number[];
	height: number;
	/** Fixed width; omitted, the line fills its parent. */
	width?: number;
}) {
	const colors = useTokens();
	const [measured, setMeasured] = useState(0);
	const drawn = width ?? measured;
	const onLayout = (event: LayoutChangeEvent) =>
		setMeasured(Math.round(event.nativeEvent.layout.width));
	const min = Math.min(...values);
	const span = Math.max(...values) - min || 1;
	const x = (index: number) =>
		values.length < 2
			? drawn / 2
			: PAD + (index / (values.length - 1)) * (drawn - PAD * 2);
	const y = (value: number) =>
		values.length < 2
			? height / 2
			: height - PAD - ((value - min) / span) * (height - PAD * 2);
	const last = values.length - 1;
	return (
		<View
			testID="sparkline"
			onLayout={width === undefined ? onLayout : undefined}
			importantForAccessibility="no-hide-descendants"
			accessibilityElementsHidden
			style={{ width, height }}
		>
			{drawn > 0 && values.length > 0 ? (
				<Svg width={drawn} height={height}>
					{values.length > 1 ? (
						<Polyline
							points={values.map((v, i) => `${x(i)},${y(v)}`).join(" ")}
							fill="none"
							stroke={colors.textMuted}
							strokeWidth={2}
							strokeLinejoin="round"
							strokeLinecap="round"
						/>
					) : null}
					<Circle
						cx={x(last)}
						cy={y(values[last] as number)}
						r={3}
						fill={colors.text}
					/>
				</Svg>
			) : null}
		</View>
	);
}
