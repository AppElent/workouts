import { legalPageUrl } from "@foundry/core";
import { createFileRoute } from "@tanstack/react-router";
import { DeleteAccountCard } from "#/components/account/DeleteAccountCard";
import { ExportDataCard } from "#/components/account/ExportDataCard";
import { ReportProblem } from "#/components/account/ReportProblem";
import { TestDataCard } from "#/components/account/TestDataCard";
import { WhatsNewLink } from "#/components/whats-new/WhatsNewLink";
import { ProfilePanel } from "#/lib/auth/ProfilePanel";
import { useI18n, useMessages } from "#/lib/i18n";
import { pageTitle } from "#/lib/i18n/head";

export const Route = createFileRoute("/_app/_authed/account/")({
	ssr: false,
	head: ({ matches }) => ({
		meta: [pageTitle(matches, (messages) => messages.nav.profile.label)],
	}),
	component: AccountPage,
});

function AccountPage() {
	const { nav, legal } = useMessages();
	const { locale } = useI18n();
	return (
		<div className="p-4 md:p-6 max-w-4xl mx-auto flex flex-col gap-6">
			<h1 className="text-2xl font-bold text-text">{nav.profile.label}</h1>
			<ProfilePanel />
			<ExportDataCard />
			<TestDataCard />
			<WhatsNewLink />
			<ReportProblem />
			<DeleteAccountCard />
			<a
				href={legalPageUrl("privacy", locale)}
				className="text-sm text-text-muted hover:text-text"
			>
				{legal.privacy}
			</a>
		</div>
	);
}
