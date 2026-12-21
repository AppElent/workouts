import { releaseForVersion } from "@foundry/core";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { View } from "react-native";
import { fmt, useI18n } from "../../i18n";
import { spacing } from "../../theme";
import {
	DisclosureRow,
	FormScreen,
	FormSection,
	TextAction,
} from "../../ui/form";
import { AppText } from "../../ui/text";
import { ReleaseNotes } from "./release-notes";
import { useWhatsNewFeed } from "./whats-new-feed";

/**
 * The sheet after an update (`use-whats-new-prompt.ts`): the release of the
 * version that was installed. Close, or a swipe down, leaves it; Profile ›
 * What's new keeps it.
 */
export function WhatsNewReleaseScreen() {
	const { version } = useLocalSearchParams<{ version: string }>();
	const { t, locale } = useI18n();
	const copy = t.whatsNew;
	const router = useRouter();
	const state = useWhatsNewFeed();
	const release =
		state.status === "ready" && version
			? releaseForVersion(state.feed, version)
			: null;
	const close = () =>
		router.canGoBack() ? router.back() : router.replace("/");
	return (
		<>
			<Stack.Screen
				options={{
					title: "",
					headerRight: () => (
						<TextAction label={copy.close} tone="neutral" onPress={close} />
					),
				}}
			/>
			<FormScreen
				nativeSheet
				primaryAction={{ label: copy.close, onPress: close }}
			>
				<View testID="whats-new-release-screen" style={{ gap: spacing.sm }}>
					<AppText variant="title" accessibilityRole="header">
						{fmt(copy.noticeTitle, { version: version ?? "" })}
					</AppText>
				</View>
				{release ? (
					<>
						<ReleaseNotes release={release} />
						<FormSection>
							<DisclosureRow
								label={copy.allUpdates}
								onPress={() =>
									WebBrowser.openBrowserAsync(release.page[locale])
								}
							/>
						</FormSection>
					</>
				) : state.status === "loading" ? (
					<AppText variant="secondary">{copy.loading}</AppText>
				) : (
					<AppText variant="secondary">{copy.unavailable}</AppText>
				)}
			</FormScreen>
		</>
	);
}
