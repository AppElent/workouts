import { Link, useRouterState } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Lock } from "lucide-react";
import { useState } from "react";
import { LanguageToggle } from "#/components/LanguageToggle";
import { HeaderUser } from "#/lib/auth/HeaderUser";
import { AUTH_PATHS } from "#/lib/auth/paths";
import { useMessages } from "#/lib/i18n";
import {
	activeTrainPage,
	inSection,
	useNavItems,
	useTrainPages,
} from "./navItems";

const ITEM =
	"flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors";

function itemTone(active: boolean, locked: boolean) {
	return active
		? "bg-accent-dim text-accent-ink"
		: locked
			? "text-text-faint hover:text-text hover:bg-text/5"
			: "text-text-muted hover:text-text hover:bg-text/5";
}

/** From 768 px: the five main items, with Train's pages as a group (APP-1227). */
export function Sidebar() {
	const [collapsed, setCollapsed] = useState(false);
	const { location } = useRouterState();
	const { nav } = useMessages();
	const navItems = useNavItems();
	const trainPages = useTrainPages();
	const trainPage = activeTrainPage(location.pathname);

	return (
		<aside
			className={[
				"hidden md:flex flex-col h-screen sticky top-0 border-r border-border bg-surface transition-all duration-200",
				collapsed ? "w-16" : "w-56",
			].join(" ")}
		>
			<div className="flex items-center gap-2 px-4 py-5 border-b border-border">
				<img
					src="/logo192.png"
					alt=""
					width={28}
					height={28}
					className="shrink-0 w-7 h-7 rounded-md"
				/>
				{!collapsed && (
					<span className="font-bold text-sm text-text truncate">
						{nav.appName}
					</span>
				)}
			</div>

			<nav
				aria-label={nav.main}
				className="flex-1 overflow-y-auto py-4 flex flex-col gap-1 px-2"
			>
				{navItems.map(({ to, key, sections, label, Icon, locked }) => {
					if (key === "train" && !collapsed)
						return (
							<div key={to}>
								<p
									id="nav-train"
									className={[
										ITEM,
										"pointer-events-none",
										trainPage ? "text-text" : "text-text-muted",
									].join(" ")}
								>
									<Icon size={18} strokeWidth={1.75} className="shrink-0" />
									<span className="flex-1">{label}</span>
								</p>
								<ul
									aria-labelledby="nav-train"
									className="flex flex-col gap-0.5 pl-7"
								>
									{trainPages.map((page) => {
										const active = !page.locked && trainPage === page.to;
										return (
											<li key={page.to}>
												<Link
													to={page.locked ? AUTH_PATHS.signIn : page.to}
													className={[
														ITEM,
														"py-1.5",
														itemTone(active, page.locked),
													].join(" ")}
													aria-current={active ? "page" : undefined}
												>
													<span className="flex-1">{page.label}</span>
													{page.locked && (
														<Lock size={13} className="shrink-0 opacity-70" />
													)}
												</Link>
											</li>
										);
									})}
								</ul>
							</div>
						);
					const active =
						!locked &&
						sections.some((prefix) => inSection(location.pathname, prefix));
					return (
						<Link
							key={to}
							to={locked ? AUTH_PATHS.signIn : to}
							title={collapsed ? label : undefined}
							aria-label={collapsed ? label : undefined}
							className={[ITEM, itemTone(active, locked)].join(" ")}
							aria-current={active ? "page" : undefined}
						>
							<Icon
								size={18}
								strokeWidth={active ? 2.5 : 1.75}
								className="shrink-0"
							/>
							{!collapsed && <span className="flex-1">{label}</span>}
							{!collapsed && locked && (
								<Lock size={13} className="shrink-0 opacity-70" />
							)}
						</Link>
					);
				})}
			</nav>

			<div className="flex items-center justify-center p-3 border-t border-border">
				<HeaderUser />
			</div>

			{!collapsed && (
				<div className="flex items-center justify-center border-t border-border">
					<LanguageToggle />
				</div>
			)}

			<button
				type="button"
				onClick={() => setCollapsed((c) => !c)}
				className="flex items-center justify-center p-3 border-t border-border text-text-muted hover:text-text transition-colors"
				aria-label={collapsed ? nav.expandSidebar : nav.collapseSidebar}
			>
				{collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
			</button>
		</aside>
	);
}
