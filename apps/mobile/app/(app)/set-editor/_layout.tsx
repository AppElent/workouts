import { Stack } from "expo-router";
import { useTokens } from "../../../src/theme";
import { stackChrome } from "../../../src/ui/stack-chrome";
export default function SetEditorLayout() {
	const colors = useTokens();
	return (
		<Stack
			screenOptions={{
				...stackChrome(colors),
				headerBackButtonDisplayMode: "minimal",
				headerShadowVisible: false,
				headerStyle: { backgroundColor: colors.bg },
				contentStyle: { backgroundColor: colors.bg },
			}}
		/>
	);
}
