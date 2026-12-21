import type { WhatsNewRelease } from "@foundry/core";
import { Image } from "expo-image";
import { useWindowDimensions, View } from "react-native";
import { dateLocale, fmt, type Locale, useI18n } from "../../i18n";
import { radius, spacing, useTokens } from "../../theme";
import { AppText } from "../../ui/text";

/** `YYYY-MM-DD` in full, such as "11 December 2026" or "11 december 2026". */
export function formatReleaseDay(locale: Locale, day: string): string {
	const at = Date.parse(`${day}T00:00:00Z`);
	if (Number.isNaN(at)) return day;
	return new Intl.DateTimeFormat(dateLocale(locale), {
		day: "numeric",
		month: "long",
		year: "numeric",
		timeZone: "UTC",
	}).format(new Date(at));
}

export function useReleaseTitle() {
	const { t } = useI18n();
	return (release: WhatsNewRelease) =>
		release.version
			? fmt(t.whatsNew.version, { version: release.version })
			: t.whatsNew.webRelease;
}

/** One release's updates, newest day first, in the app's language. */
export function ReleaseNotes({ release }: { release: WhatsNewRelease }) {
	const { t, locale } = useI18n();
	const colors = useTokens();
	const { width: windowWidth } = useWindowDimensions();
	// The column inside a screen's padding and a card's.
	const column = windowWidth - spacing.md * 4;
	return (
		<View style={{ gap: spacing.lg }}>
			{release.updates.map((update) => (
				<View key={update.date} style={{ gap: spacing.md }}>
					<AppText variant="label" accessibilityRole="header">
						{formatReleaseDay(locale, update.date)}
					</AppText>
					{update.new.map((item) => (
						<View key={item.title.en} style={{ gap: spacing.xs }}>
							<AppText variant="heading">{item.title[locale]}</AppText>
							<AppText variant="secondary">{item.body[locale]}</AppText>
							{item.screenshots.map((shot) => {
								// Shots are 2x: half size, never wider than the column.
								const width = Math.min(shot.width / 2, column);
								return (
									<Image
										key={shot.url}
										source={shot.url}
										accessible
										accessibilityRole="image"
										accessibilityLabel={shot.alt[locale]}
										contentFit="contain"
										style={{
											width,
											aspectRatio: shot.width / shot.height,
											marginTop: spacing.xs,
											borderRadius: radius.card,
											borderWidth: 1,
											borderColor: colors.border,
										}}
									/>
								);
							})}
						</View>
					))}
					{update.fixed.length > 0 ? (
						<View style={{ gap: spacing.xs }}>
							<AppText variant="heading">{t.whatsNew.fixed}</AppText>
							{update.fixed.map((fix) => (
								<AppText key={fix.en} variant="secondary">
									{`• ${fix[locale]}`}
								</AppText>
							))}
						</View>
					) : null}
				</View>
			))}
		</View>
	);
}
