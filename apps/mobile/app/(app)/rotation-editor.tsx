import { Stack, useNavigation, usePreventRemove, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { RotationEditorScreen } from "../../src/features/training/rotation/rotation-editor-screen";
import { useI18n } from "../../src/i18n";
import { useTokens } from "../../src/theme";
import { useConfirm } from "../../src/ui/confirm-dialog";

export default function RotationEditorRoute() {
	const router = useRouter();
	const navigation = useNavigation();
	const confirm = useConfirm();
	const colors = useTokens();
	const copy = useI18n().t.rotation;
	const [busy, setBusy] = useState(false);
	const [dirty, setDirty] = useState(false);
	// Set by a save that went through, or a Cancel the person confirmed.
	const [leaving, setLeaving] = useState(false);
	const askDiscard = () =>
		confirm({
			title: copy.discardTitle,
			message: copy.discardMessage,
			confirmLabel: copy.discard,
			cancelLabel: copy.keepEditing,
			destructive: true,
		});
	// While a save is in flight the editor stays: no Cancel, swipe or back.
	// With unsaved edits, swipe and back ask before discarding them.
	usePreventRemove(busy || (dirty && !leaving), ({ data }) => {
		if (busy) return;
		void askDiscard().then((ok) => {
			if (ok) navigation.dispatch(data.action);
		});
	});
	// Leave once the hold has lifted: a save clears `busy` and closes together.
	useEffect(() => {
		if (leaving && !busy) router.back();
	}, [leaving, busy, router]);
	const close = () => setLeaving(true);
	const cancel = async () => {
		if (!dirty || (await askDiscard())) close();
	};
	return (
		<>
			<Stack.Screen options={{ gestureEnabled: !busy }} />
			<RotationEditorScreen
				onClose={close}
				onBusyChange={setBusy}
				onDirtyChange={setDirty}
			/>
			{Platform.OS === "ios" ? (
				<Stack.Toolbar placement="left">
					<Stack.Toolbar.Button
						onPress={() => void cancel()}
						disabled={busy}
						tintColor={colors.accent}
					>
						{copy.cancel}
					</Stack.Toolbar.Button>
				</Stack.Toolbar>
			) : null}
		</>
	);
}
