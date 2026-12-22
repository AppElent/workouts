import { Link } from "@tanstack/react-router";
import { useMessages } from "#/lib/i18n";

/** Profile's entry to the release notes. */
export function WhatsNewLink() {
	const text = useMessages().whatsNew;
	return (
		<section className="group relative rounded-xl border border-border bg-surface p-4 has-focus-visible:ring-3 has-focus-visible:ring-accent-ink/40">
			{/* The link stretches over the card, so the whole card is its hit area. */}
			<Link
				to="/account/whats-new"
				className="text-sm font-semibold text-text focus-visible:outline-hidden after:absolute after:inset-0 after:rounded-xl group-hover:text-accent-ink"
			>
				{text.title}
			</Link>
			<p className="mt-1 text-xs text-text-muted">{text.footer}</p>
		</section>
	);
}
