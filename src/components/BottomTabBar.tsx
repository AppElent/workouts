import { Link, useRouterState } from "@tanstack/react-router";
import { AUTH_PATHS } from "#/lib/auth/paths";
import { useMessages } from "#/lib/i18n";
import { inSection, useNavItems } from "./navItems";

/** Below 768 px: the five main items (APP-1227). */
export function BottomTabBar() {
	const { location } = useRouterState();
	const navItems = useNavItems();
	const { nav } = useMessages();

	return (
		<nav
			aria-label={nav.main}
			className="fixed bottom-0 inset-x-0 z-40 border-t border-border bg-surface md:hidden"
		>
			<div className="flex items-stretch">
				{navItems.map(({ to, sections, shortLabel, Icon, locked }) => {
					const active =
						!locked &&
						sections.some((prefix) => inSection(location.pathname, prefix));
					return (
						<Link
							key={to}
							to={locked ? AUTH_PATHS.signIn : to}
							className={[
								"flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 py-2 text-micro font-medium transition-colors",
								active
									? "text-accent-ink"
									: locked
										? "text-text-faint"
										: "text-text-muted",
							].join(" ")}
							aria-current={active ? "page" : undefined}
						>
							<Icon size={20} strokeWidth={active ? 2.5 : 1.75} />
							<span className="max-w-full">{shortLabel}</span>
						</Link>
					);
				})}
			</div>
		</nav>
	);
}
