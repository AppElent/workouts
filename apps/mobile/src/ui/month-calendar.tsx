import type { IsoDate } from "@foundry/core";
import { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import {
	formatLongDate,
	isoDateToLocalDate,
	todayIsoDate,
	toIsoDate,
} from "../dates/calendar-day";
import { dateLocale, useI18n } from "../i18n";
import {
	glyphSize,
	radius,
	spacing,
	type Tokens,
	useThemedStyles,
} from "../theme";
import { AppText, TextScaleCap } from "./text";

/**
 * A day column is a seventh of the screen, so at the largest text sizes its
 * weekday and day number would wrap per character (APP-1349, as APP-1342).
 * Past this scale the grid's text stops growing; each text stays on one line.
 */
const GRID_MAX_TEXT_SCALE = 1.5;

export type MonthCalendarLabels = {
	previousMonth: string;
	nextMonth: string;
	today: string;
	selected: string;
};

function monthAnchor(date: IsoDate): Date {
	const selected = isoDateToLocalDate(date);
	return new Date(selected.getFullYear(), selected.getMonth(), 1, 12);
}

function monthDays(year: number, month: number): number {
	return new Date(year, month + 1, 0, 12).getDate();
}

function mondayOffset(year: number, month: number): number {
	return (new Date(year, month, 1, 12).getDay() + 6) % 7;
}

function dateForDay(year: number, month: number, day: number): IsoDate {
	return toIsoDate(new Date(year, month, day, 12));
}

function monthTitle(date: Date, locale: string): string {
	return date.toLocaleDateString(locale, { month: "long", year: "numeric" });
}

function weekdays(locale: string): string[] {
	const monday = new Date(2024, 0, 1, 12);
	return Array.from({ length: 7 }, (_, index) => {
		const date = new Date(monday);
		date.setDate(monday.getDate() + index);
		return date.toLocaleDateString(locale, { weekday: "short" });
	});
}

export function MonthCalendar({
	selectedDate,
	onSelect,
	today = todayIsoDate(),
	labels,
	markedDates,
	highlightedDates,
	onMonthChange,
}: {
	selectedDate: IsoDate;
	onSelect: (date: IsoDate) => void;
	today?: IsoDate;
	labels?: Partial<MonthCalendarLabels>;
	markedDates?: ReadonlySet<string>;
	/** A span shown as one band, such as the chosen week. */
	highlightedDates?: ReadonlySet<string>;
	onMonthChange?: (date: string) => void;
}) {
	const styles = useThemedStyles(createStyles);
	const { t, locale } = useI18n();
	const copy = { ...t.common.calendar, ...labels };
	const [visibleMonth, setVisibleMonth] = useState(() =>
		monthAnchor(selectedDate),
	);
	useEffect(() => {
		setVisibleMonth(monthAnchor(selectedDate));
	}, [selectedDate]);

	const year = visibleMonth.getFullYear();
	const month = visibleMonth.getMonth();
	useEffect(() => {
		onMonthChange?.(toIsoDate(visibleMonth));
	}, [visibleMonth, onMonthChange]);
	const days = useMemo(
		() =>
			Array.from({ length: monthDays(year, month) }, (_, index) => index + 1),
		[month, year],
	);
	const cells: { day: number | null; key: string }[] = [
		...Array.from({ length: mondayOffset(year, month) }, (_, index) => ({
			day: null,
			key: `empty-${year}-${month}-${index}`,
		})),
		...days.map((day) => ({ day, key: dateForDay(year, month, day) })),
	];
	while (cells.length % 7 !== 0) {
		cells.push({ day: null, key: `empty-${year}-${month}-${cells.length}` });
	}

	const moveMonth = (delta: number) => {
		setVisibleMonth(new Date(year, month + delta, 1, 12));
	};

	return (
		<View accessibilityRole="summary" style={styles.root}>
			<View style={styles.header}>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={copy.previousMonth}
					onPress={() => moveMonth(-1)}
					style={styles.navButton}
				>
					<AppText variant="heading" style={styles.navGlyph}>
						‹
					</AppText>
				</Pressable>
				<AppText
					variant="heading"
					accessibilityRole="header"
					style={styles.title}
				>
					{monthTitle(visibleMonth, dateLocale(locale))}
				</AppText>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={copy.nextMonth}
					onPress={() => moveMonth(1)}
					style={styles.navButton}
				>
					<AppText variant="heading" style={styles.navGlyph}>
						›
					</AppText>
				</Pressable>
			</View>
			<TextScaleCap.Provider value={GRID_MAX_TEXT_SCALE}>
				<View style={styles.weekdays}>
					{weekdays(dateLocale(locale)).map((weekday) => (
						<AppText
							key={weekday}
							variant="caption"
							numberOfLines={1}
							style={styles.weekday}
						>
							{weekday}
						</AppText>
					))}
				</View>
				<View style={styles.grid}>
					{cells.map((cell) => {
						if (cell.day === null) {
							return <View key={cell.key} style={styles.cell} />;
						}
						const date = cell.key;
						const isSelected = date === selectedDate;
						const isToday = date === today;
						return (
							<Pressable
								key={date}
								accessibilityRole="button"
								accessibilityLabel={`${formatLongDate(date, locale)}, ${date}${isSelected ? `, ${copy.selected}` : ""}`}
								accessibilityState={{ selected: isSelected }}
								onPress={() => onSelect(date)}
								style={({ pressed }) => [
									styles.cell,
									highlightedDates?.has(date) && styles.highlighted,
									isSelected && styles.selected,
									isToday && !isSelected && styles.today,
									pressed && styles.pressed,
								]}
							>
								<AppText
									numberOfLines={1}
									style={isSelected ? styles.selectedText : undefined}
								>
									{cell.day}
								</AppText>
								{markedDates?.has(date) ? (
									<View
										style={[
											{ width: 4, height: 4, borderRadius: 2 },
											isSelected ? styles.selectedDot : styles.dot,
										]}
									/>
								) : null}
							</Pressable>
						);
					})}
				</View>
			</TextScaleCap.Provider>
			<Pressable
				accessibilityRole="button"
				accessibilityLabel={copy.today}
				onPress={() => onSelect(today)}
				style={styles.todayButton}
			>
				<AppText style={styles.todayText}>{copy.today}</AppText>
			</Pressable>
		</View>
	);
}

const createStyles = (colors: Tokens) =>
	StyleSheet.create({
		root: { gap: spacing.sm },
		dot: { backgroundColor: colors.accent },
		selectedDot: { backgroundColor: colors.onAccent },
		header: { flexDirection: "row", alignItems: "center" },
		title: { flex: 1, textAlign: "center", textTransform: "capitalize" },
		navButton: {
			minWidth: 44,
			minHeight: 44,
			alignItems: "center",
			justifyContent: "center",
			borderRadius: radius.pill,
		},
		navGlyph: { color: colors.accent, fontSize: glyphSize.xl },
		weekdays: { flexDirection: "row" },
		weekday: { flex: 1, textAlign: "center", fontWeight: "700" },
		grid: { flexDirection: "row", flexWrap: "wrap" },
		cell: {
			width: "14.2857%",
			minHeight: 44,
			alignItems: "center",
			justifyContent: "center",
			borderRadius: radius.pill,
		},
		selected: { backgroundColor: colors.accentFill },
		highlighted: { backgroundColor: colors.accentDim, borderRadius: 0 },
		selectedText: { color: colors.onAccent, fontWeight: "800" },
		today: { borderColor: colors.accent, borderWidth: 1 },
		pressed: { backgroundColor: colors.surface2 },
		todayButton: { alignSelf: "center", padding: spacing.sm, minHeight: 44 },
		todayText: { color: colors.accent, fontWeight: "800" },
	});
