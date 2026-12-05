import type { Tokens } from "../theme";

/**
 * The accent rule for navigation chrome: lime marks what can be tapped (the
 * back chevron, header buttons) and never the title, which takes the text
 * token at every size. Every `Stack` spreads this into its `screenOptions`;
 * a screen that sets its own `headerTitleStyle` keeps `color: colors.text`.
 *
 * iOS 26+ ignores this tint on Liquid Glass bar items (APP-1289): each
 * `Stack.Toolbar` item sets `tintColor` itself, and SwiftUI header controls
 * draw in `colors.accent`. The system back chevron cannot be tinted from JS
 * and stays in the text colour there.
 */
export function stackChrome(colors: Tokens) {
	return {
		headerTintColor: colors.accent,
		headerTitleStyle: { color: colors.text },
		headerLargeTitleStyle: { color: colors.text },
	};
}
