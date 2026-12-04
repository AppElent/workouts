import { Stack } from "expo-router";
import { StartActivityProvider } from "../../../src/features/training/start-activity/start-activity-flow";
import { useTokens } from "../../../src/theme";
import { stackChrome } from "../../../src/ui/stack-chrome";
export default function StartActivityLayout() {
	const colors = useTokens();
	return (
		<StartActivityProvider>
			<Stack
				screenOptions={{
					...stackChrome(colors),
					headerBackButtonDisplayMode: "minimal",
					contentStyle: { backgroundColor: colors.bg },
				}}
			/>
		</StartActivityProvider>
	);
}
