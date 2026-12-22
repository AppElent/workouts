import { listedReleases } from "@foundry/core";
import * as WebBrowser from "expo-web-browser";
import { View } from "react-native";
import { useI18n } from "../../i18n";
import { spacing } from "../../theme";
import {
	DisclosureRow,
	FormScreen,
	FormSection,
	GroupedSurface,
} from "../../ui/form";
import { AppText } from "../../ui/text";
import {
	formatReleaseDay,
	ReleaseNotes,
	useReleaseTitle,
} from "./release-notes";
import { useWhatsNewFeed } from "./whats-new-feed";

/** Profile › What's new: every release in the feed that is out, newest first. */
export function WhatsNewScreen() {
	const { t, locale } = useI18n();
	const copy = t.whatsNew;
	const state = useWhatsNewFeed();
	const title = useReleaseTitle();
	const releases = state.status === "ready" ? listedReleases(state.feed) : [];
	return (
		<FormScreen avoidKeyboard={false}>
			{state.status === "loading" ? (
				<AppText variant="secondary" accessibilityRole="progressbar">
					{copy.loading}
				</AppText>
			) : state.status === "unavailable" ? (
				<AppText variant="secondary">{copy.unavailable}</AppText>
			) : releases.length === 0 ? (
				<AppText variant="secondary">{copy.empty}</AppText>
			) : (
				releases.map((release) => (
					<GroupedSurface key={release.id} style={{ gap: spacing.md }}>
						<View style={{ gap: spacing.xs }}>
							<AppText variant="title" accessibilityRole="header">
								{title(release)}
							</AppText>
							<AppText variant="footnote">
								{[
									release.stage ? copy.stage[release.stage] : null,
									formatReleaseDay(locale, release.date),
								]
									.filter(Boolean)
									.join(" · ")}
							</AppText>
						</View>
						<ReleaseNotes release={release} />
					</GroupedSurface>
				))
			)}
			{state.status === "ready" ? (
				<FormSection>
					<DisclosureRow
						label={copy.allUpdates}
						onPress={() => WebBrowser.openBrowserAsync(state.feed.page[locale])}
					/>
				</FormSection>
			) : null}
		</FormScreen>
	);
}
