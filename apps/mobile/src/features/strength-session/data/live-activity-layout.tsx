/**
 * The strength session's Live Activity: lock screen banner, Dynamic Island,
 * and `bannerSmall`, which expo-widgets draws for `.small`: the Apple Watch's
 * Smart Stack (APP-1183, `designs/watch/watch_final.md`).
 *
 * The `'widget'` directive compiles this function to a string that the widget
 * extension evaluates with `@expo/ui/swift-ui` as globals. It cannot close
 * over anything in this module: copy and colours arrive formatted in props
 * (see `live-activity-props.ts`). Both clocks are system timer texts, so they
 * keep counting while the app is suspended. At the rest's end a timer mask
 * swaps the countdown for "Rest over" without an update (`atRestEnd`; the watch
 * has its own mask, `smallGate`);
 * `isStale` (the app passes the rest's end as the stale date) and `restOver`
 * (the app saw the rest run out) keep it there.
 */
import {
	HStack,
	Image,
	Mask,
	ProgressView,
	Spacer,
	Text,
	VStack,
	ZStack,
} from "@expo/ui/swift-ui";
import {
	activityBackgroundTint,
	background,
	contrast,
	font,
	foregroundStyle,
	frame,
	labelsHidden,
	lineLimit,
	luminanceToAlpha,
	minimumScaleFactor,
	monospacedDigit,
	multilineTextAlignment,
	offset,
	padding,
	scaleEffect,
	tint,
} from "@expo/ui/swift-ui/modifiers";
import type { LiveActivityComponent } from "expo-widgets";
import type { ReactNode } from "react";
import type { LiveActivityProps } from "./live-activity-props";

export const sessionLiveActivityLayout: LiveActivityComponent<
	LiveActivityProps
> = (props, environment) => {
	"widget";
	const scheme = props.colors;
	// The app says so while it runs; `atRestEnd` and the stale date say so while
	// it is suspended.
	const resting = props.restEndsAt !== null && !environment.isStale;
	const restOver =
		props.restOver ||
		(props.restEndsAt !== null && environment.isStale === true);
	const elapsedFrom = new Date(props.startedAt);
	const restRange =
		props.restEndsAt !== null
			? {
					lower: new Date(Math.min(props.restFrom, props.restEndsAt)),
					upper: new Date(props.restEndsAt),
				}
			: null;
	const detail = [props.setLine, props.loadLine].filter(Boolean).join(" · ");

	// Timer text takes all the width it is offered, so pin it to the trailing edge.
	const elapsed = (color: string, size: number, width = 72) => (
		<Text
			date={elapsedFrom}
			dateStyle="timer"
			modifiers={[
				font({ size, weight: "semibold" }),
				monospacedDigit(),
				foregroundStyle(color),
				multilineTextAlignment("trailing"),
				// Past an hour "1:02:03" shrinks to fit instead of being cut off.
				lineLimit(1),
				minimumScaleFactor(0.75),
				frame({ width, alignment: "trailing" }),
			]}
		/>
	);
	// Sized to fit "10:00" at this size, so the label beside it stays close.
	const countdown = (
		color: string,
		size: number,
		alignment: "leading" | "center" | "trailing" = "leading",
	) =>
		restRange ? (
			<Text
				timerInterval={restRange}
				countsDown
				modifiers={[
					font({ size, weight: "bold" }),
					monospacedDigit(),
					foregroundStyle(color),
					frame({ width: size * 2.9, alignment }),
				]}
			/>
		) : null;
	const icon = (color: string) => (
		<Image systemName="dumbbell.fill" color={color} />
	);

	// iOS applies the stale date no sooner than about 2 minutes after the last
	// update, so a short rest would sit at 0:00 (APP-917). A timer progress bar
	// over the rest's last 50 ms is empty before the end and full after it;
	// pushed to black and white and stretched over the slot, it is a mask that
	// flips at the end on its own.
	const restEndsAt = props.restEndsAt;
	const gate = (afterEnd: boolean) =>
		restEndsAt === null ? null : (
			<ProgressView
				timerInterval={{
					lower: new Date(restEndsAt - 50),
					upper: new Date(restEndsAt),
				}}
				countsDown={!afterEnd}
				modifiers={[
					labelsHidden(),
					tint("#FFFFFF"),
					foregroundStyle("#000000"),
					background("#000000"),
					// The grey track goes clear, the white fill opaque.
					contrast(100),
					luminanceToAlpha(),
					scaleEffect({ x: 1.5, y: 40 }),
				]}
			/>
		);
	const atRestEnd = (
		during: ReactNode,
		after: ReactNode,
		alignment: "leading" | "center" | "trailing",
		mask: (afterEnd: boolean) => ReactNode = gate,
	) => (
		<ZStack alignment={alignment}>
			<Mask>
				{during}
				<Mask.Content>{mask(false)}</Mask.Content>
			</Mask>
			<Mask>
				{after}
				<Mask.Content>{mask(true)}</Mask.Content>
			</Mask>
		</ZStack>
	);

	// Two short lines fit the slot beside the camera, also as "Rust voorbij".
	const compactRestOver = (
		<Text
			modifiers={[
				font({ size: 12, weight: "bold" }),
				foregroundStyle(scheme.accent),
				multilineTextAlignment("trailing"),
				lineLimit(2),
				minimumScaleFactor(0.75),
				// Clear of the rounded end, which cuts off the "j".
				padding({ trailing: 4 }),
			]}
		>
			{props.labels.restOver}
		</Text>
	);

	/** Exercise, then set and load; under the countdown while resting. */
	const body = (colors: typeof scheme) => {
		const restOverLine = (
			<Text
				modifiers={[
					font({ size: 28, weight: "bold" }),
					foregroundStyle(colors.accent),
				]}
			>
				{props.labels.restOver}
			</Text>
		);
		return (
			<VStack alignment="leading" spacing={2}>
				{resting
					? atRestEnd(
							<HStack spacing={8} alignment="firstTextBaseline">
								{countdown(colors.accent, 34)}
								<Text
									modifiers={[
										font({ textStyle: "subheadline" }),
										foregroundStyle(colors.muted),
									]}
								>
									{props.labels.rest}
								</Text>
							</HStack>,
							restOverLine,
							"leading",
						)
					: restOver
						? restOverLine
						: null}
				{props.exercise ? (
					<Text
						modifiers={[
							font(
								resting || restOver
									? { textStyle: "subheadline", weight: "semibold" }
									: { size: 22, weight: "bold" },
							),
							foregroundStyle(colors.text),
							lineLimit(1),
						]}
					>
						{resting || restOver
							? `${props.labels.next} · ${props.exercise}`
							: props.exercise}
					</Text>
				) : null}
				{detail ? (
					<Text
						modifiers={[
							font({ textStyle: "subheadline" }),
							monospacedDigit(),
							foregroundStyle(colors.muted),
							lineLimit(1),
						]}
					>
						{detail}
					</Text>
				) : null}
			</VStack>
		);
	};

	// Smart Stack: three lines on a black watch card, in SF Rounded.
	const small = (color: string, weight: "regular" | "semibold") => [
		font({ size: 14, weight, design: "rounded" }),
		monospacedDigit(),
		foregroundStyle(color),
		lineLimit(1),
		minimumScaleFactor(0.75),
	];
	const smallRest = [
		font({ size: 24, weight: "bold", design: "rounded" }),
		foregroundStyle(scheme.accent),
		lineLimit(1),
	];
	// The three lines don't fit the card, so a line that can shrink does. The
	// countdown can't and holds its line open; this fixed height (its own, rounded
	// up) keeps the line the same once the countdown is gone (APP-1756).
	const smallRestOver = (
		<Text
			modifiers={[
				...smallRest,
				minimumScaleFactor(0.75),
				frame({ height: 29 }),
			]}
		>
			{props.labels.restOver}
		</Text>
	);
	// watchOS ignores `luminanceToAlpha`, so `gate` hides nothing there, and a
	// timer bar's track stays opaque: `colorInvert` turns it black, but the top
	// text then blacks out the one below. So the mask is the last digit of a
	// timer over the rest's last second, stretched until the slot sees only the
	// digit's middle: open in a "0", solid in a "1". The offset puts the spot
	// where the hole and the stem overlap in the slot's middle; it belongs to
	// this font, size and width (APP-1183).
	const smallGate = (afterEnd: boolean) =>
		restEndsAt === null ? null : (
			<Text
				timerInterval={{
					lower: new Date(restEndsAt - 1000),
					upper: new Date(restEndsAt),
				}}
				countsDown={!afterEnd}
				modifiers={[
					font({ size: 24, weight: "bold" }),
					monospacedDigit(),
					multilineTextAlignment("trailing"),
					lineLimit(1),
					frame({ width: 70, alignment: "trailing" }),
					offset({ x: -29 }),
					scaleEffect({ x: 130, y: 5 }),
				]}
			/>
		);
	const smallCountdown = (
		<HStack spacing={6} alignment="firstTextBaseline">
			<Text modifiers={smallRest}>{props.labels.rest}</Text>
			{countdown(scheme.accent, 24)}
		</HStack>
	);
	const smallExercise = props.exercise
		? [props.exercise, props.loadLine].filter(Boolean).join(" ")
		: null;

	return {
		bannerSmall: (
			<VStack
				alignment="leading"
				spacing={1}
				modifiers={[
					frame({ maxWidth: 10_000, alignment: "leading" }),
					padding({ horizontal: 10, vertical: 8 }),
					activityBackgroundTint(scheme.bg),
				]}
			>
				<HStack spacing={4}>
					<Text modifiers={small(scheme.muted, "semibold")}>{props.title}</Text>
					<Spacer />
					{elapsed(scheme.muted, 14, 56)}
				</HStack>
				{resting
					? atRestEnd(smallCountdown, smallRestOver, "leading", smallGate)
					: restOver
						? smallRestOver
						: null}
				{smallExercise ? (
					<Text modifiers={small(scheme.text, "regular")}>
						{resting || restOver
							? `${props.labels.next}: ${smallExercise}`
							: smallExercise}
					</Text>
				) : null}
			</VStack>
		),
		banner: (
			<VStack
				alignment="leading"
				spacing={8}
				modifiers={[
					// Full width, so the header's Spacer pushes the clock right.
					frame({ maxWidth: 10_000, alignment: "leading" }),
					padding({ all: 16 }),
					activityBackgroundTint(scheme.bg),
				]}
			>
				<HStack spacing={6}>
					{icon(scheme.accent)}
					<Text
						modifiers={[
							font({ textStyle: "footnote", weight: "semibold" }),
							foregroundStyle(scheme.muted),
							lineLimit(1),
						]}
					>
						{props.title}
					</Text>
					<Spacer />
					{elapsed(scheme.muted, 15)}
				</HStack>
				{body(scheme)}
			</VStack>
		),
		compactLeading: (
			<HStack spacing={4}>
				{icon(scheme.accent)}
				{props.exercise ? (
					<Text
						modifiers={[
							font({ textStyle: "caption", weight: "semibold" }),
							foregroundStyle(scheme.text),
							lineLimit(1),
							frame({ maxWidth: 80, alignment: "leading" }),
						]}
					>
						{props.exercise}
					</Text>
				) : null}
			</HStack>
		),
		compactTrailing: (
			<HStack modifiers={[frame({ width: 52, alignment: "trailing" })]}>
				{resting
					? atRestEnd(
							countdown(scheme.accent, 15, "trailing"),
							compactRestOver,
							"trailing",
						)
					: restOver
						? compactRestOver
						: elapsed(scheme.text, 15, 52)}
			</HStack>
		),
		minimal: resting
			? atRestEnd(
					countdown(scheme.accent, 13, "center"),
					icon(scheme.accent),
					"center",
				)
			: icon(scheme.accent),
		expandedLeading: (
			<HStack spacing={6} modifiers={[padding({ leading: 4 })]}>
				{icon(scheme.accent)}
				<Text
					modifiers={[
						font({ textStyle: "footnote", weight: "semibold" }),
						foregroundStyle(scheme.muted),
						lineLimit(1),
					]}
				>
					{props.title}
				</Text>
			</HStack>
		),
		expandedTrailing: (
			<HStack modifiers={[padding({ trailing: 4 })]}>
				{elapsed(scheme.muted, 15)}
			</HStack>
		),
		expandedBottom: (
			<HStack modifiers={[padding({ horizontal: 4, bottom: 4 })]}>
				{body(scheme)}
				<Spacer />
			</HStack>
		),
	};
};
