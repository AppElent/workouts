import { useAuth, useClerk, useUser } from "@clerk/expo";
import { ACCOUNT_PORTAL_URL, legalPageUrl } from "@foundry/core";
import { useConvex } from "convex/react";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { leaveSignedOutNotice } from "../../auth/signed-out-notice";
import { api } from "../../convex/api";
import { useOnline } from "../../convex/online";
import { useQuery } from "../../convex/query-cache";
import { useI18n } from "../../i18n";
import { reportError } from "../../observability/errors";
import * as ImagePicker from "../../observability/native-presentation";
import { spacing, useTokens } from "../../theme";
import { useConfirm } from "../../ui/confirm-dialog";
import {
	DisclosureRow,
	FormScreen,
	FormSection,
	FormTextField,
	TextAction,
} from "../../ui/form";
import { AppText } from "../../ui/text";
import { useToast } from "../../ui/toast";
import { useScreenWrite } from "../../ui/use-screen-write";
import { useAccountDeletion } from "../local-data/account-data-maintenance-provider";
import { exportAccountData } from "./account-export";
import { revokeAppleSignIn } from "./apple-revocation";
import { hasRecentSignIn } from "./recent-sign-in";

type DeletionMode = "deleteData" | "deleteAccount";
const ACCOUNT_TASKS = ["name", "photo", "export"] as const;
type AccountTask = (typeof ACCOUNT_TASKS)[number];

export function AccountScreen() {
	const { user } = useUser();
	const clerk = useClerk();
	const { signOut, sessionId } = useAuth();
	const { t, locale } = useI18n();
	const c = t.account;
	const colors = useTokens();
	const toast = useToast();
	const confirm = useConfirm();
	const router = useRouter();
	const convex = useConvex();
	const deleteAccountData = useAccountDeletion();
	const online = useOnline();
	const blocker = useQuery(api.account.deletionBlocker, {});
	const [firstName, setFirstName] = useState(user?.firstName ?? "");
	const [lastName, setLastName] = useState(user?.lastName ?? "");
	const screenWrite = useScreenWrite();
	const busy =
		ACCOUNT_TASKS.find((task) => screenWrite.isPending(task)) ?? null;
	const deletionPending = useRef(false);

	const [checking, setChecking] = useState<DeletionMode | null>(null);
	const [signInNeeded, setSignInNeeded] = useState<DeletionMode | null>(null);
	const [signingOut, setSigningOut] = useState(false);

	if (!user) return null;
	const name = user.fullName || user.username || t.profile.account;
	const initials = name
		.split(/\s+/)
		.map((part) => part[0])
		.slice(0, 2)
		.join("");
	const nameChanged =
		firstName.trim() !== (user.firstName ?? "") ||
		lastName.trim() !== (user.lastName ?? "");
	const methods = [
		...(user.passwordEnabled ? [c.password] : []),
		...user.externalAccounts.map(
			(account) =>
				account.providerTitle?.() ?? account.provider.replace(/^oauth_/, ""),
		),
	];

	const run = (
		task: AccountTask,
		work: () => Promise<unknown>,
		failure: string,
	) => screenWrite.run(failure, work, { key: [task, "account"] });

	const saveName = () =>
		run(
			"name",
			async () => {
				await user.update({
					firstName: firstName.trim(),
					lastName: lastName.trim(),
				});
				toast.success(c.saved);
			},
			c.saveError,
		);

	const changePhoto = () =>
		run(
			"photo",
			async () => {
				if (!(await ImagePicker.requestMediaLibraryPermissionsAsync()).granted)
					return;
				const result = await ImagePicker.launchImageLibraryAsync({
					mediaTypes: ["images"],
					allowsEditing: true,
					aspect: [1, 1],
					quality: 0.8,
					base64: true,
					exif: false,
				});
				const asset = result.canceled ? null : result.assets[0];
				if (!asset?.base64) return;
				await user.setProfileImage({
					file: `data:${asset.mimeType ?? "image/jpeg"};base64,${asset.base64}`,
				});
				toast.success(c.photoSaved);
			},
			c.photoError,
		);

	const removePhoto = () =>
		run(
			"photo",
			async () => {
				await user.setProfileImage({ file: null });
				toast.success(c.photoSaved);
			},
			c.photoError,
		);

	async function requestDeletion(mode: DeletionMode) {
		if (deletionPending.current || !user) return;
		const subject = user.id;
		const isCurrent = () =>
			clerk.user?.id === subject && clerk.session?.id === sessionId;
		deletionPending.current = true;
		try {
			const confirmed = await confirm({
				title: c[mode],
				message:
					mode === "deleteData" ? c.deleteDataConfirm : c.deleteAccountConfirm,
				confirmLabel: c[mode],
				cancelLabel: c.cancel,
				destructive: true,
			});
			if (!confirmed) return;
			setChecking(mode);
			setSignInNeeded(null);
			async function recentSignIn() {
				try {
					if (sessionId && isCurrent()) {
						const recent = await hasRecentSignIn(clerk);
						if (isCurrent()) {
							if (!recent) setSignInNeeded(mode);
							return recent;
						}
					}
				} catch (error) {
					reportError(error, "account.checkRecentSignIn");
				}
				toast.error(c.deletion.signInCheckError);
				return false;
			}
			if (!(await recentSignIn()) || !sessionId) return;
			const account = { subject, sessionId, isCurrent };
			if (mode === "deleteData") {
				deleteAccountData({ ...account, mode });
				return;
			}
			const apple = await revokeAppleSignIn(user, convex);
			if (apple === "cancelled") return;
			// The Apple sheet can outlast the window.
			if (apple !== "notLinked" && !(await recentSignIn())) return;
			deleteAccountData({ ...account, mode, apple });
		} finally {
			setChecking(null);
			deletionPending.current = false;
		}
	}

	/** Signs out; the sign-in screen says to come back and delete again. */
	async function signInAgain() {
		if (!sessionId || clerk.session?.id !== sessionId) return;
		setSigningOut(true);
		leaveSignedOutNotice(
			signInNeeded === "deleteData" ? "signInToDeleteData" : "signInToDelete",
		);
		try {
			await signOut({ sessionId });
		} catch {
			leaveSignedOutNotice(null);
			setSigningOut(false);
			toast.error(t.profile.signOutError);
		}
	}

	const recovery = (
		<>
			<View style={styles.row}>
				<AppText accessibilityRole="alert">
					{signInNeeded === "deleteData"
						? c.deletion.dataSignInFirst
						: c.deletion.signInFirst}
				</AppText>
			</View>
			<TextAction
				label={c.deletion.signInAgain}
				disabled={signingOut}
				onPress={() => void signInAgain()}
			/>
		</>
	);
	const deletionDisabled =
		checking !== null ||
		signingOut ||
		!online ||
		blocker !== null ||
		busy !== null;
	return (
		<FormScreen>
			<FormSection>
				<View style={styles.identity}>
					{user.hasImage ? (
						<Image source={user.imageUrl} style={styles.avatar} />
					) : (
						<View style={[styles.avatar, { backgroundColor: colors.surface2 }]}>
							<AppText variant="heading">{initials}</AppText>
						</View>
					)}
					<View style={styles.identityText}>
						<AppText variant="heading">{name}</AppText>
						<AppText variant="footnote">
							{user.primaryEmailAddress?.emailAddress}
						</AppText>
					</View>
					{busy === "photo" ? <ActivityIndicator /> : null}
				</View>
				<TextAction
					label={c.changePhoto}
					disabled={busy !== null}
					onPress={() => void changePhoto()}
				/>
				{user.hasImage ? (
					<TextAction
						label={c.removePhoto}
						tone="neutral"
						disabled={busy !== null}
						onPress={() => void removePhoto()}
					/>
				) : null}
			</FormSection>

			<FormSection title={c.details}>
				<FormTextField
					label={c.firstName}
					value={firstName}
					onChangeText={setFirstName}
					autoComplete="given-name"
					textContentType="givenName"
				/>
				<FormTextField
					label={c.lastName}
					value={lastName}
					onChangeText={setLastName}
					autoComplete="family-name"
					textContentType="familyName"
				/>
				<TextAction
					label={c.save}
					disabled={!nameChanged || busy !== null}
					onPress={() => void saveName()}
				/>
				{user.emailAddresses.map((address) => (
					<View key={address.id} style={styles.row}>
						<AppText variant="label">{c.email}</AppText>
						<AppText selectable>{address.emailAddress}</AppText>
					</View>
				))}
				{methods.length > 0 ? (
					<View style={styles.row}>
						<AppText variant="label">{c.signInMethods}</AppText>
						<AppText>{methods.join(", ")}</AppText>
					</View>
				) : null}
				{user.passwordEnabled ? (
					<DisclosureRow
						label={c.changePassword}
						onPress={() => router.push("/change-password")}
					/>
				) : null}
			</FormSection>

			<FormSection footer={c.portalFooter}>
				<DisclosureRow
					label={c.portal}
					onPress={() => WebBrowser.openBrowserAsync(ACCOUNT_PORTAL_URL)}
				/>
			</FormSection>

			<FormSection
				title={c.exportTitle}
				footer={online ? c.exportFooter : c.exportOffline}
			>
				<TextAction
					label={busy === "export" ? c.exporting : c.export}
					disabled={!online || busy !== null}
					onPress={() =>
						void run("export", () => exportAccountData(convex), c.exportError)
					}
				/>
			</FormSection>

			<FormSection>
				<DisclosureRow
					label={t.profile.privacy}
					onPress={() =>
						WebBrowser.openBrowserAsync(legalPageUrl("privacy", locale))
					}
				/>
			</FormSection>

			<FormSection
				title={c.dataTitle}
				footer={
					!online
						? c.deletion.offline
						: blocker
							? c.deletion.refusals[blocker]
							: c.deleteDataFooter
				}
			>
				<TextAction
					label={c.deleteData}
					tone="destructive"
					disabled={deletionDisabled}
					onPress={() => void requestDeletion("deleteData")}
				/>
				{checking === "deleteData" ? (
					<ActivityIndicator accessibilityLabel={c.deleteData} />
				) : null}
				{signInNeeded === "deleteData" ? recovery : null}
			</FormSection>

			<FormSection
				footer={
					user.deleteSelfEnabled
						? c.deleteAccountFooter
						: c.deleteAccountUnavailable
				}
			>
				<TextAction
					label={c.deleteAccount}
					tone="destructive"
					disabled={deletionDisabled || !user.deleteSelfEnabled}
					onPress={() => void requestDeletion("deleteAccount")}
				/>
				{checking === "deleteAccount" ? (
					<ActivityIndicator accessibilityLabel={c.deleteAccount} />
				) : null}
				{signInNeeded === "deleteAccount" ? recovery : null}
			</FormSection>
		</FormScreen>
	);
}

const styles = StyleSheet.create({
	identity: {
		flexDirection: "row",
		alignItems: "center",
		gap: spacing.md,
		padding: spacing.md,
	},
	identityText: { flex: 1, gap: spacing.xs },
	avatar: {
		width: 52,
		height: 52,
		borderRadius: 26,
		alignItems: "center",
		justifyContent: "center",
	},
	row: { padding: spacing.md, gap: spacing.xs },
});
