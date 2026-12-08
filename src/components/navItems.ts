import { useAuth } from "@clerk/react";
import { HOSTED_WORKOUTS_ENABLED } from "@foundry/core/features";
import { useRouter } from "@tanstack/react-router";
import {
	BookOpen,
	Dumbbell,
	House,
	type LucideIcon,
	Radio,
	TrendingUp,
	User,
} from "lucide-react";
import { useMessages } from "#/lib/i18n";
import type { FileRouteTypes } from "#/routeTree.gen";

type Path = FileRouteTypes["to"];

/** The pages Train groups (APP-1227): its hub, then Routines, WODs and History. */
const TRAIN_PAGES = [
	{ to: "/train", key: "log" },
	{ to: "/routines", key: "routines" },
	{ to: "/wods", key: "wods" },
	{ to: "/train/history", key: "history" },
] as const satisfies readonly { to: Path; key: string }[];

/**
 * The five main items, the same as the iPhone. `sections` are the path
 * prefixes that keep an item selected.
 */
const NAV_ITEMS = [
	{ to: "/dashboard", key: "home", Icon: House, sections: ["/dashboard"] },
	{
		to: "/train",
		key: "train",
		Icon: Dumbbell,
		sections: ["/train", "/log", "/routines", "/wods"],
	},
	{
		to: "/exercises",
		key: "exercises",
		Icon: BookOpen,
		sections: ["/exercises"],
	},
	{
		to: "/hosted-workouts",
		key: "hostedWorkouts",
		Icon: Radio,
		sections: ["/hosted-workouts"],
	},
	{
		to: "/progress",
		key: "progress",
		Icon: TrendingUp,
		sections: ["/progress"],
	},
	{ to: "/account", key: "profile", Icon: User, sections: ["/account"] },
] as const satisfies readonly {
	to: Path;
	key: string;
	Icon: LucideIcon;
	sections: readonly string[];
}[];

/** Parked Hosted Workouts (APP-437) drop out of the nav. */
const VISIBLE_NAV_ITEMS = NAV_ITEMS.filter(
	(item) => HOSTED_WORKOUTS_ENABLED || item.key !== "hostedWorkouts",
);

const AUTHED_LAYOUT_ID = "/_app/_authed" satisfies FileRouteTypes["id"];

/** Whether `pathname` is `prefix` or a page below it. */
export function inSection(pathname: string, prefix: string) {
	return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/** The Train page `pathname` shows, for the sidebar group: History wins over its hub. */
export function activeTrainPage(pathname: string): Path | undefined {
	if (inSection(pathname, "/train/history")) return "/train/history";
	if (inSection(pathname, "/train") || inSection(pathname, "/log"))
		return "/train";
	return TRAIN_PAGES.find((page) => inSection(pathname, page.to))?.to;
}

function useLocked() {
	const { isSignedIn } = useAuth();
	const router = useRouter();
	return (to: Path) =>
		!isSignedIn &&
		router
			.getMatchedRoutes(to)[0]
			.some((route) => route.id === AUTHED_LAYOUT_ID);
}

/**
 * Nav items with localized labels. An item is `locked` while signed out when
 * its route sits under the `_authed` layout.
 */
export function useNavItems() {
	const { nav } = useMessages();
	const locked = useLocked();
	return VISIBLE_NAV_ITEMS.map((item) => ({
		...item,
		label: nav[item.key].label,
		shortLabel: nav[item.key].shortLabel,
		locked: locked(item.to),
	}));
}

/** The sidebar's Train group, with localized labels. */
export function useTrainPages() {
	const { nav } = useMessages();
	const locked = useLocked();
	return TRAIN_PAGES.map((page) => ({
		...page,
		label: nav[page.key].label,
		locked: locked(page.to),
	}));
}
