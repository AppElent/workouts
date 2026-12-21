import { listedReleases } from "@foundry/core";
import { createFileRoute } from "@tanstack/react-router";
import {
	ReleaseNotes,
	useReleaseTitle,
} from "#/components/whats-new/ReleaseNotes";
import { useWhatsNewFeed } from "#/components/whats-new/useWhatsNewFeed";
import { useI18n } from "#/lib/i18n";
import { formatLongDay } from "#/lib/i18n/format";
import { pageTitle } from "#/lib/i18n/head";

export const Route = createFileRoute("/_app/_authed/account/whats-new")({
	ssr: false,
	head: ({ matches }) => ({
		meta: [pageTitle(matches, (messages) => messages.whatsNew.title)],
	}),
	component: WhatsNewPage,
});

function WhatsNewPage() {
	const { locale, messages } = useI18n();
	const copy = messages.whatsNew;
	const state = useWhatsNewFeed();
	const title = useReleaseTitle();
	const releases = state.status === "ready" ? listedReleases(state.feed) : [];
	return (
		<div className="p-4 md:p-6 max-w-3xl mx-auto flex flex-col gap-6">
			<h1 className="text-2xl font-bold text-text">{copy.title}</h1>
			{state.status === "loading" ? (
				<p className="text-sm text-text-muted" role="status">
					{copy.loading}
				</p>
			) : state.status === "unavailable" ? (
				<p className="text-sm text-text-muted">{copy.unavailable}</p>
			) : releases.length === 0 ? (
				<p className="text-sm text-text-muted">{copy.empty}</p>
			) : (
				releases.map((release) => (
					<section
						key={release.id}
						aria-labelledby={`release-${release.id}`}
						className="rounded-xl border border-border bg-surface p-4 md:p-5 flex flex-col gap-4"
					>
						<header className="flex flex-col gap-1">
							<h2
								id={`release-${release.id}`}
								className="text-lg font-semibold text-text"
							>
								{title(release)}
							</h2>
							<p className="text-xs text-text-muted">
								{[
									release.stage ? copy.stage[release.stage] : null,
									formatLongDay(locale, release.date),
								]
									.filter(Boolean)
									.join(" · ")}
							</p>
						</header>
						<ReleaseNotes release={release} headingLevel={2} />
					</section>
				))
			)}
			{state.status === "ready" ? (
				<a
					href={state.feed.page[locale]}
					target="_blank"
					rel="noopener noreferrer"
					className="text-sm text-accent-ink hover:underline"
				>
					{copy.allUpdates}
				</a>
			) : null}
		</div>
	);
}
