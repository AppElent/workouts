import { api } from "@convex/_generated/api";
import { plural } from "@foundry/core";
import {
	createFileRoute,
	type ErrorComponentProps,
	Link,
	useRouter,
} from "@tanstack/react-router";
import { usePaginatedQuery } from "convex/react";
import { AlertTriangle, ChevronRight, History } from "lucide-react";
import { Fragment, useEffect } from "react";
import { SessionRow } from "#/components/train/SessionRow";
import {
	formatDuration,
	formatMonth,
	formatSessionDay,
	formatVolume,
	groupByMonth,
	sessionName,
} from "#/components/train/sessionFormat";
import { Button } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/empty-state";
import { useI18n, useMessages } from "#/lib/i18n";
import { reportError } from "#/lib/observability/errors";

export const Route = createFileRoute("/_app/_authed/train/history")({
	component: HistoryPage,
	errorComponent: HistoryError,
});

const HISTORY_PAGE_SIZE = 20;

function Header() {
	const { nav, train } = useMessages();
	return (
		<>
			<nav
				aria-label={train.history.breadcrumb}
				className="mb-1 text-xs text-text-muted"
			>
				<Link
					to="/train"
					className="text-accent-ink hover:underline focus-visible:underline"
				>
					{nav.train.label}
				</Link>
				<span aria-hidden="true"> › </span>
				<span aria-current="page">{train.history.title}</span>
			</nav>
			<h1 className="mb-4 text-2xl font-bold text-text">
				{train.history.title}
			</h1>
		</>
	);
}

/** History (APP-1227): finished strength sessions with "Load more". */
function HistoryPage() {
	const { locale, messages } = useI18n();
	const t = messages.train.history;
	const { results, status, loadMore } = usePaginatedQuery(
		api.workoutSessions.listHistory,
		{},
		{ initialNumItems: HISTORY_PAGE_SIZE },
	);

	if (status === "LoadingFirstPage")
		return (
			<div className="p-4 md:p-6 max-w-4xl mx-auto">
				<Header />
				<div aria-busy="true" className="flex flex-col gap-3">
					{[0, 1, 2, 3, 4].map((row) => (
						<div
							key={row}
							className="h-12 animate-pulse rounded-lg bg-surface-2"
						/>
					))}
				</div>
			</div>
		);

	if (results.length === 0)
		return (
			<div className="p-4 md:p-6 max-w-4xl mx-auto">
				<Header />
				<EmptyState
					icon={History}
					title={t.emptyTitle}
					description={t.emptyBody}
					action={
						<Link
							to="/train"
							className="inline-flex h-10 items-center rounded-full bg-accent-fill px-5 text-sm font-bold text-on-accent hover:bg-accent-pressed"
						>
							{t.startSession}
						</Link>
					}
				/>
			</div>
		);

	const groups = groupByMonth(results);
	const summary = messages.train.summary;

	return (
		<div className="p-4 md:p-6 max-w-4xl mx-auto">
			<Header />

			{/* Phone and tablet: rows grouped by month. */}
			<div className="flex flex-col gap-5 md:hidden">
				{groups.map((group) => (
					<section key={group.key}>
						<h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-text-muted">
							{formatMonth(locale, group.at)}
						</h2>
						<div className="flex flex-col divide-y divide-border rounded-xl border border-border bg-surface px-4">
							{group.sessions.map((session) => (
								<SessionRow key={session._id} session={session} />
							))}
						</div>
					</section>
				))}
			</div>

			{/* From 768 px: a table per month. */}
			<table className="hidden w-full border-separate border-spacing-0 text-sm md:table">
				<thead>
					<tr className="text-left text-xs text-text-muted">
						<th scope="col" className="pb-2 font-medium">
							{t.session}
						</th>
						<th scope="col" className="pb-2 font-medium">
							{t.date}
						</th>
						<th scope="col" className="pb-2 font-medium">
							{t.duration}
						</th>
						<th scope="col" className="pb-2 text-right font-medium">
							{t.sets}
						</th>
						<th scope="col" className="pb-2 text-right font-medium">
							{t.volume}
						</th>
						<th scope="col" className="pb-2">
							<span className="sr-only">{t.session}</span>
						</th>
					</tr>
				</thead>
				<tbody>
					{groups.map((group) => (
						<Fragment key={group.key}>
							<tr>
								<th
									scope="colgroup"
									colSpan={6}
									className="pt-4 pb-1 text-left text-xs font-semibold uppercase tracking-wide text-text-muted"
								>
									{formatMonth(locale, group.at)}
								</th>
							</tr>
							{group.sessions.map((session) => (
								<tr key={session._id} className="group">
									<td className="border-t border-border py-2.5 pr-3">
										<Link
											to="/log/$sessionId"
											params={{ sessionId: session._id }}
											className="font-semibold text-text hover:underline focus-visible:underline"
										>
											{sessionName(locale, summary, session)}
										</Link>
									</td>
									<td className="border-t border-border py-2.5 pr-3 text-text-muted">
										{formatSessionDay(locale, session.date)}
									</td>
									<td className="border-t border-border py-2.5 pr-3 text-text-muted">
										{formatDuration(summary, session.durationSeconds)}
									</td>
									<td className="border-t border-border py-2.5 pr-3 text-right tabular-nums text-text-muted">
										{session.setCount}
									</td>
									<td className="border-t border-border py-2.5 text-right font-semibold tabular-nums text-text">
										{formatVolume(locale, session.volumeKg)}
									</td>
									<td className="w-6 border-t border-border py-2.5 text-right">
										<ChevronRight
											size={16}
											aria-hidden="true"
											className="inline text-text-faint"
										/>
									</td>
								</tr>
							))}
						</Fragment>
					))}
				</tbody>
			</table>

			<div className="mt-5 flex flex-col items-center gap-2">
				{status === "Exhausted" ? (
					<p className="text-sm text-text-muted">
						{plural(locale, results.length, t.end)}
					</p>
				) : (
					<Button
						variant="outline"
						className="h-11 rounded-full px-6"
						loading={status === "LoadingMore"}
						onClick={() => loadMore(HISTORY_PAGE_SIZE)}
					>
						{status === "LoadingMore" ? t.loading : t.loadMore}
					</Button>
				)}
			</div>
		</div>
	);
}

function HistoryError({ error, reset }: ErrorComponentProps) {
	const t = useMessages().train.history;
	const router = useRouter();
	useEffect(() => reportError(error, "history.load"), [error]);
	return (
		<div className="p-4 md:p-6 max-w-4xl mx-auto">
			<Header />
			<EmptyState
				icon={AlertTriangle}
				title={t.errorTitle}
				description={t.errorBody}
				action={
					<Button
						variant="outline"
						onClick={() => {
							reset();
							void router.invalidate();
						}}
					>
						{t.retry}
					</Button>
				}
			/>
		</div>
	);
}
