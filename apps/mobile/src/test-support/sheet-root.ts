import type { screen } from "@testing-library/react-native";

type HostElement = ReturnType<typeof screen.getByText>;

/**
 * The view around the ScrollView that holds `child`. A screen in a `formSheet`
 * needs `collapsable={false}` there: flattened, react-native-screens takes it
 * for a sheet header and gives the ScrollView no height on iOS (APP-1491).
 */
export function sheetRootOf(child: HostElement) {
	let node: HostElement | null = child;
	while (node && node.type !== "RCTScrollView") node = node.parent;
	return node?.parent;
}
