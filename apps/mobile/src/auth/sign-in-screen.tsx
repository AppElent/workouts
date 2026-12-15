/**
 * Email and password, an emailed code (`sign-in-code`), or a social provider
 * (`SocialButtons`). A forgotten password resets through `forgot-password`;
 * that link is off while a password or code sign-in is pending.
 * New accounts start at `sign-up`.
 *
 * The submit does not navigate: `finalize()` (in `usePasswordSignIn`) flips
 * `isSignedIn`, the `(auth)` layout above redirects to `/`, and this screen
 * unmounts.
 *
 * After deleting Foundry data or the AppElent account, the confirmation shows
 * here (`signed-out-notice.ts`): the signed-in layout and its toasts are gone.
 *
 * `autoComplete` / `textContentType` are what let the platform password
 * manager fill this — and offer to save the password made on `sign-up`.
 */
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import type { TextInputInstance } from "react-native";
import { useI18n } from "../i18n";
import { PrimaryButton } from "../ui/button";
import { AppText } from "../ui/text";
import {
	AuthInput,
	AuthLink,
	AuthMessage,
	AuthNotice,
	AuthScreen,
} from "./auth-form";
import { devLogin } from "./config";
import { clearSignedOutNotice, signedOutNotice } from "./signed-out-notice";
import { SocialButtons } from "./social-buttons";
import { useCredentialFields } from "./use-credential-fields";
import { useEmailCodeSignIn } from "./use-email-code-sign-in";
import { usePasswordSignIn } from "./use-password-sign-in";

export function SignInScreen() {
	const router = useRouter();
	const { t } = useI18n();
	const copy = t.signIn;
	const { submit, busy, error } = usePasswordSignIn();
	const emailCode = useEmailCodeSignIn();
	const [codeHint, setCodeHint] = useState<string | null>(null);
	// Shown once: a later visit to sign-in does not repeat it.
	const [notice] = useState(signedOutNotice);
	useEffect(clearSignedOutNotice, []);
	const deletion = t.account.deletion;
	// AutoFill can change a field without `onChangeText`; submit its final text.
	const form = useCredentialFields(
		{ email: devLogin?.email ?? "", password: devLogin?.password ?? "" },
		(latest) => {
			if (latest.email.trim() && latest.password) {
				void submit(latest.email, latest.password);
			}
		},
	);
	const { email, password } = form.values;
	const passwordRef = useRef<TextInputInstance>(null);

	const ready = email.trim().length > 0 && password.length > 0;
	// A reset runs on the same Clerk attempt, so it cannot start mid sign-in.
	const signingIn = busy || emailCode.busy;

	async function sendCode() {
		setCodeHint(null);
		if (!email.trim()) {
			setCodeHint(copy.emailFirst);
			return;
		}
		if (await emailCode.send(email)) {
			router.push({
				pathname: "/sign-in-code",
				params: { email: email.trim() },
			});
		}
	}

	return (
		<AuthScreen
			title="Foundry"
			subtitle={copy.tagline}
			footer={
				<>
					<AuthLink
						label={t.resetPassword.link}
						disabled={signingIn}
						onPress={() =>
							router.push({
								pathname: "/forgot-password",
								params: { email: email.trim() },
							})
						}
					/>
					<AuthLink label={copy.emailCode} onPress={sendCode} />
					<AuthLink
						prompt={copy.noAccount}
						label={copy.createAccount}
						onPress={() => router.replace("/sign-up")}
					/>
					{devLogin ? (
						<AppText variant="caption" style={{ textAlign: "center" }}>
							{copy.devNote}
						</AppText>
					) : null}
				</>
			}
		>
			{notice === "dataDeleted" ? (
				<AuthNotice
					title={deletion.dataDeleted}
					detail={deletion.dataDeletedDetail}
				/>
			) : notice === "signInToDeleteData" ? (
				<AuthNotice
					title={deletion.signInToDeleteData}
					detail={deletion.signInToDeleteDataDetail}
				/>
			) : notice === "signInToDelete" ? (
				<AuthNotice
					title={deletion.signInToDelete}
					detail={deletion.signInToDeleteDetail}
				/>
			) : notice?.kind === "accountDeleted" ? (
				<AuthNotice
					title={deletion.accountDeleted}
					detail={
						notice.apple === "revoked"
							? deletion.accountDeletedAppleRevokedDetail
							: notice.apple === "notRevoked"
								? deletion.accountDeletedAppleNotRevokedDetail
								: deletion.accountDeletedDetail
					}
				/>
			) : null}
			<AuthInput
				placeholder={copy.email}
				{...form.field("email")}
				autoCapitalize="none"
				autoCorrect={false}
				keyboardType="email-address"
				autoComplete="email"
				textContentType="username"
				returnKeyType="next"
				submitBehavior="submit"
				onSubmitEditing={() => passwordRef.current?.focus()}
			/>
			<AuthInput
				ref={passwordRef}
				placeholder={copy.password}
				{...form.field("password")}
				secureTextEntry
				autoCapitalize="none"
				autoComplete="current-password"
				textContentType="password"
				returnKeyType="go"
				onSubmitEditing={form.submitFrom("password")}
			/>

			<AuthMessage message={codeHint ?? emailCode.error ?? error} />

			<PrimaryButton
				label={copy.submit}
				loading={busy || emailCode.busy}
				disabled={!ready && !form.editing}
				onPress={form.press}
				testID="sign-in-submit"
			/>

			<SocialButtons />
		</AuthScreen>
	);
}
