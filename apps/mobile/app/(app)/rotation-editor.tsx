import { Stack, useRouter } from "expo-router";
import { Platform } from "react-native";
import { RotationEditorScreen } from "../../src/features/training/rotation/rotation-editor-screen";
import { useI18n } from "../../src/i18n";
import { useTokens } from "../../src/theme";

export default function RotationEditorRoute() {
	const router = useRouter();
	const colors = useTokens();
	const copy = useI18n().t.rotation;
	const close = () => router.back();
	return (
		<>
			<RotationEditorScreen onClose={close} />
			{Platform.OS === "ios" ? (
				<Stack.Toolbar placement="left">
					<Stack.Toolbar.Button onPress={close} tintColor={colors.accent}>
						{copy.cancel}
					</Stack.Toolbar.Button>
				</Stack.Toolbar>
			) : null}
		</>
	);
}
