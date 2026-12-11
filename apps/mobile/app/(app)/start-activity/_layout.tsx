import { Stack } from "expo-router";
import { StartActivityProvider } from "../../../src/features/training/start-activity/start-activity-flow";
import { useI18n } from "../../../src/i18n";
import { useTokens } from "../../../src/theme";
import { stackChrome } from "../../../src/ui/stack-chrome";
export default function StartActivityLayout() {
	const colors = useTokens();
	const { t } = useI18n();
	return (
		<StartActivityProvider>
			<Stack
				screenOptions={{
					...stackChrome(colors),
					headerBackButtonDisplayMode: "minimal",
					contentStyle: { backgroundColor: colors.bg },
				}}
			>
				<Stack.Screen name="wod-editor" options={{ title: t.training.wod }} />
			</Stack>
		</StartActivityProvider>
	);
}
