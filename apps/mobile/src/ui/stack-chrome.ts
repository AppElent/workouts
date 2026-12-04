import type { Tokens } from "../theme";

/**
 * The accent rule for navigation chrome: lime marks what can be tapped (the
 * back chevron, header buttons) and never the title, which takes the text
 * token at every size. Every `Stack` spreads this into its `screenOptions`;
 * a screen that sets its own `headerTitleStyle` keeps `color: colors.text`.
 */
export function stackChrome(colors: Tokens) {
	return {
		headerTintColor: colors.accent,
		headerTitleStyle: { color: colors.text },
		headerLargeTitleStyle: { color: colors.text },
	};
}
