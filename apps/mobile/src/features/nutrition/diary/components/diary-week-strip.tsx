import { shiftIsoDate } from "@foundry/core";
import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import {
	Pressable,
	ScrollView,
	type ScrollViewInstance,
	View,
} from "react-native";
import { useNutritionDrafts } from "../../../../data/nutrition-drafts";
import {
	formatLongDate,
	isoDateToLocalDate,
	toIsoDate,
} from "../../../../dates/calendar-day";
import { dateLocale, plural, useI18n } from "../../../../i18n";
import { radius, useTokens } from "../../../../theme";
import { AppText, TextScaleCap } from "../../../../ui/text";
import { useLoggedDiaryDates } from "../use-logged-diary-dates";
import { useTrainedDates } from "../use-trained-dates";

/**
 * A day column is a seventh of the screen, so at the largest text sizes its
 * weekday and date would wrap per character (APP-1342). Past this scale the
 * strip stops growing; each text also stays on one line.
 */
const STRIP_MAX_TEXT_SCALE = 1.5;

export function DiaryWeekStrip({
	date,
	onChange,
	loggedDates: knownDates,
}: {
	date: string;
	onChange: (date: string) => void;
	loggedDates?: ReadonlySet<string>;
}) {
	const { locale, t } = useI18n();
	const colors = useTokens();
	const scroll = useRef<ScrollViewInstance>(null);
	const [width, setWidth] = useState(0);
	const d = isoDateToLocalDate(date);
	d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
	const monday = toIsoDate(d);
	const drafts = useNutritionDrafts({
		startDate: shiftIsoDate(monday, -7),
		endDate: shiftIsoDate(monday, 13),
	});
	const fetchedDates = useLoggedDiaryDates(
		shiftIsoDate(monday, -7),
		shiftIsoDate(monday, 13),
	);
	const loggedDates = new Set([...fetchedDates, ...(knownDates ?? [])]);
	const trainedDates = useTrainedDates(
		shiftIsoDate(monday, -7),
		shiftIsoDate(monday, 13),
	);
	useEffect(() => {
		if (width && monday)
			scroll.current?.scrollTo({ x: width, animated: false });
	}, [width, monday]);
	return (
		<View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
			<TextScaleCap.Provider value={STRIP_MAX_TEXT_SCALE}>
				<ScrollView
					ref={scroll}
					horizontal
					pagingEnabled
					showsHorizontalScrollIndicator={false}
					onMomentumScrollEnd={(e) => {
						if (!width) return;
						const page = Math.round(e.nativeEvent.contentOffset.x / width);
						if (page !== 1) onChange(shiftIsoDate(date, (page - 1) * 7));
					}}
				>
					{[-1, 0, 1].map((week) => (
						<View
							key={week}
							style={{ width, flexDirection: "row", paddingVertical: 8 }}
						>
							{Array.from({ length: 7 }, (_, i) => {
								const day = shiftIsoDate(monday, week * 7 + i);
								const selected = day === date;
								const noteCount = drafts.listForDate(day).length;
								const noteLabel = plural(
									locale,
									noteCount,
									t.nutrition.diary.unresolvedNotes,
								);
								const trained = trainedDates.has(day);
								const local = isoDateToLocalDate(day);
								return (
									<Pressable
										key={day}
										accessibilityRole="button"
										accessibilityLabel={[
											formatLongDate(day, locale),
											trained ? t.nutrition.trainingMarker.label : "",
											noteCount ? noteLabel : "",
										]
											.filter(Boolean)
											.join(", ")}
										accessibilityState={{ selected }}
										onPress={() => onChange(day)}
										style={{
											flex: 1,
											minHeight: 56,
											marginHorizontal: 3,
											alignItems: "center",
											justifyContent: "center",
											borderRadius: radius.lg,
											backgroundColor: selected ? colors.accentFill : undefined,
											gap: 2,
										}}
									>
										<AppText
											variant="caption"
											numberOfLines={1}
											style={{
												color: selected ? colors.onAccent : colors.textMuted,
												textTransform: "uppercase",
											}}
										>
											{local
												.toLocaleDateString(dateLocale(locale), {
													weekday: "short",
												})
												.slice(0, 2)}
										</AppText>
										<AppText
											variant="row"
											numberOfLines={1}
											style={{
												color: selected ? colors.onAccent : colors.text,
											}}
										>
											{local.getDate()}
										</AppText>
										<View
											style={{
												height: 12,
												flexDirection: "row",
												alignItems: "center",
												justifyContent: "center",
												gap: 4,
											}}
										>
											{loggedDates.has(day) ? (
												<View
													style={{
														width: 4,
														height: 4,
														borderRadius: 2,
														backgroundColor: selected
															? colors.onAccent
															: colors.accent,
													}}
												/>
											) : null}
											{trained ? (
												<SymbolView
													name={{
														ios: "bolt.fill",
														android: "bolt",
														web: "bolt",
													}}
													size={11}
													tintColor={selected ? colors.onAccent : colors.accent}
												/>
											) : null}
											{noteCount ? (
												<SymbolView
													name="note.text"
													size={11}
													tintColor={selected ? colors.onAccent : colors.accent}
												/>
											) : null}
										</View>
									</Pressable>
								);
							})}
						</View>
					))}
				</ScrollView>
			</TextScaleCap.Provider>
		</View>
	);
}
