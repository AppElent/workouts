import { Stack, usePreventRemove, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { RotationEditorScreen } from "../../src/features/training/rotation/rotation-editor-screen";
import { useI18n } from "../../src/i18n";
import { useTokens } from "../../src/theme";

export default function RotationEditorRoute() {
	const router = useRouter();
	const colors = useTokens();
	const copy = useI18n().t.rotation;
	const [busy, setBusy] = useState(false);
	// While a save is in flight the editor stays: no Cancel, swipe or back.
	usePreventRemove(busy, () => {});
	// Leave once the hold has lifted: a save clears `busy` and closes together.
	const [leaving, setLeaving] = useState(false);
	useEffect(() => {
		if (leaving && !busy) router.back();
	}, [leaving, busy, router]);
	const close = () => setLeaving(true);
	return (
		<>
			<Stack.Screen options={{ gestureEnabled: !busy }} />
			<RotationEditorScreen onClose={close} onBusyChange={setBusy} />
			{Platform.OS === "ios" ? (
				<Stack.Toolbar placement="left">
					<Stack.Toolbar.Button
						onPress={close}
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
