import { useAuth, useUser } from "@clerk/expo";
import * as Sentry from "@sentry/react-native";
import { useMutation } from "convex/react";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { api } from "../../convex/api";
import { useOnline } from "../../convex/online";
import { useAccountWrite } from "../../data/account-write";
import { appleHealthAvailable } from "../../data/apple-health";
import { useI18n } from "../../i18n";
import { radius, spacing, useAppearance, useTokens } from "../../theme";
import { useConfirm } from "../../ui/confirm-dialog";
import { DisclosureRow, FormScreen, FormSection } from "../../ui/form";
import { AppText } from "../../ui/text";
import { useToast } from "../../ui/toast";
import {
	isAppleHealthOn,
	useAppleHealthState,
} from "../apple-health/apple-health-state";
import { TestDataSection } from "../test-data/test-data-section";
import { forgetWatchSession, useWatchState } from "../watch/watch-pairing";
import { currentBuildInfo, formatBuildInfo } from "./build-info";

export function ProfileScreen() {
	const { user } = useUser();
	const { signOut, sessionId } = useAuth();
	const forgetWatch = useMutation(api.watch.forgetSession);
	const watch = useWatchState();
	const { preference } = useAppearance();
	const { t, locale } = useI18n();
	const c = t.profile;
	const colors = useTokens();
	const router = useRouter();
	const confirm = useConfirm();
	const toast = useToast();
	const online = useOnline();
	const { subject } = useAccountWrite();
	const [healthAvailable] = useState(appleHealthAvailable);
	const [healthState] = useAppleHealthState(subject);
	const healthOn = isAppleHealthOn(healthState);
	const [busy, setBusy] = useState(false);
	const pending = useRef(false);
	const name = user?.fullName || user?.username || c.account;
	const email = user?.primaryEmailAddress?.emailAddress;
	const initials = name
		.split(/\s+/)
		.map((part) => part[0])
		.slice(0, 2)
		.join("");
	async function leave() {
		if (pending.current) return;
		pending.current = true;
		try {
			if (
				!(await confirm({
					title: c.signOutTitle,
					message: c.signOutMessage,
					confirmLabel: c.signOut,
					cancelLabel: c.cancel,
					destructive: true,
				}))
			)
				return;
			setBusy(true);
			await forgetWatchSession(forgetWatch, sessionId);
			await signOut();
		} catch {
			toast.error(c.signOutError);
		} finally {
			pending.current = false;
			setBusy(false);
		}
	}
	return (
		<FormScreen avoidKeyboard={false}>
			{!online ? <AppText variant="footnote">{c.offline}</AppText> : null}
			<Pressable
				accessibilityRole="button"
				accessibilityLabel={`${c.accountDetails}, ${name}${email ? `, ${email}` : ""}`}
				onPress={() => router.push("/account")}
				style={{
					flexDirection: "row",
					alignItems: "center",
					gap: spacing.md,
					padding: spacing.md,
					borderRadius: radius.card,
					backgroundColor: colors.surface,
				}}
			>
				{user?.imageUrl ? (
					<Image
						source={user.imageUrl}
						style={{ width: 52, height: 52, borderRadius: 26 }}
					/>
				) : (
					<View
						style={{
							width: 52,
							height: 52,
							borderRadius: 26,
							backgroundColor: colors.surface2,
							alignItems: "center",
							justifyContent: "center",
						}}
					>
						<AppText variant="heading">{initials}</AppText>
					</View>
				)}
				<View style={{ flex: 1, gap: spacing.xs }}>
					<AppText variant="heading">{name}</AppText>
					{email ? <AppText variant="footnote">{email}</AppText> : null}
				</View>
				<AppText variant="body">›</AppText>
			</Pressable>
			<FormSection>
				<DisclosureRow
					label={c.allActivity}
					onPress={() => router.push("/activity-history")}
				/>
			</FormSection>
			<FormSection title={t.preferences.heading} separatorInset={56}>
				<DisclosureRow
					label={t.preferences.appearance}
					value={t.appearance[preference]}
					icon={{
						name: {
							ios: "circle.lefthalf.filled",
							android: "contrast",
							web: "contrast",
						},
						tile: "indigo",
					}}
					onPress={() => router.push("/appearance")}
				/>
				<DisclosureRow
					label={t.preferences.language}
					value={t.language.names[locale]}
					icon={{
						name: { ios: "globe", android: "language", web: "language" },
						tile: "blue",
					}}
					onPress={() => router.push("/language")}
				/>
				{healthAvailable ? (
					<DisclosureRow
						label={t.appleHealth.title}
						value={healthOn ? t.appleHealth.on : t.appleHealth.off}
						icon={{
							name: { ios: "heart.fill", android: "favorite", web: "favorite" },
							tile: "pink",
						}}
						onPress={() => router.push("/apple-health")}
					/>
				) : null}
				{watch.supported && watch.paired ? (
					<DisclosureRow
						label={t.preferences.appleWatch}
						icon={{
							name: { ios: "applewatch", android: "watch", web: "watch" },
							tile: "green",
						}}
						onPress={() => router.push("/apple-watch")}
					/>
				) : null}
			</FormSection>
			<FormSection title={c.nutrition} separatorInset={56}>
				<DisclosureRow
					label={c.goals}
					icon={{
						name: { ios: "target", android: "my_location", web: "my_location" },
						tile: "orange",
					}}
					onPress={() => router.push("/nutrition-goals")}
				/>
				<DisclosureRow
					label={c.library}
					icon={{
						name: {
							ios: "books.vertical.fill",
							android: "library_books",
							web: "library_books",
						},
						tile: "green",
					}}
					onPress={() => router.push("/nutrition-library")}
				/>
				<DisclosureRow
					label={t.preferences.personalMeasures}
					icon={{
						name: {
							ios: "ruler.fill",
							android: "straighten",
							web: "straighten",
						},
						tile: "purple",
					}}
					onPress={() => router.push("/personal-measures")}
				/>
				<DisclosureRow
					label={c.backup}
					icon={{
						name: { ios: "icloud.fill", android: "cloud", web: "cloud" },
						tile: "teal",
					}}
					onPress={() => router.push("/nutrition-settings")}
				/>
			</FormSection>
			<FormSection>
				<DisclosureRow
					label={t.whatsNew.title}
					onPress={() => router.push("/whats-new")}
				/>
				<DisclosureRow
					label={t.feedback.report}
					onPress={() => {
						try {
							Sentry.showFeedbackForm();
						} catch {
							toast.error(t.feedback.trigger);
						}
					}}
				/>
				{__DEV__ ? (
					<DisclosureRow
						label={t.diaryEntry.sqliteBrowser}
						onPress={() => router.push("/local-database")}
					/>
				) : null}
			</FormSection>
			<TestDataSection />
			<FormSection>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={c.signOut}
					disabled={busy}
					onPress={() => void leave()}
					style={{
						minHeight: 48,
						justifyContent: "center",
						padding: spacing.md,
					}}
				>
					<AppText style={{ color: colors.danger }}>{c.signOut}</AppText>
				</Pressable>
			</FormSection>
			<AppText variant="caption" style={{ textAlign: "center" }}>
				{formatBuildInfo(currentBuildInfo(), {
					version: c.buildVersion,
					update: c.buildUpdate,
					noUpdate: c.buildNoUpdate,
				})}
			</AppText>
		</FormScreen>
	);
}
