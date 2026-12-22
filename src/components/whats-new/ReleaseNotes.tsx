import { fmt, type WhatsNewRelease } from "@foundry/core";
import { useI18n } from "#/lib/i18n";
import { formatLongDay } from "#/lib/i18n/format";

/** A release's heading: its version, or "Website update" for a web-only one. */
export function useReleaseTitle() {
	const { messages } = useI18n();
	const copy = messages.whatsNew;
	return (release: WhatsNewRelease) =>
		release.version
			? fmt(copy.version, { version: release.version })
			: copy.webRelease;
}

/** One release's updates, newest day first, in the app's language. */
export function ReleaseNotes({
	release,
	headingLevel = 3,
}: {
	release: WhatsNewRelease;
	headingLevel?: 2 | 3;
}) {
	const { locale, messages } = useI18n();
	const copy = messages.whatsNew;
	const Day = headingLevel === 2 ? "h3" : "h4";
	return (
		<div className="flex flex-col gap-5">
			{release.updates.map((update) => (
				<section key={update.date} className="flex flex-col gap-3">
					<Day className="text-xs font-semibold uppercase tracking-wide text-text-muted">
						{formatLongDay(locale, update.date)}
					</Day>
					{update.new.length > 0 ? (
						<ul className="flex flex-col gap-4" aria-label={copy.new}>
							{update.new.map((item) => (
								<li key={item.title.en} className="flex flex-col gap-2">
									<p className="text-sm font-semibold text-text">
										{item.title[locale]}
									</p>
									<p className="text-sm text-text-muted">{item.body[locale]}</p>
									{item.screenshots.length > 0 ? (
										<div className="flex flex-wrap gap-3">
											{item.screenshots.map((shot) => (
												<img
													key={shot.url}
													src={shot.url}
													width={shot.width}
													height={shot.height}
													alt={shot.alt[locale]}
													loading="lazy"
													decoding="async"
													// Phone shots are 2x: show them at half size, never wider than the column.
													style={{ width: shot.width / 2 }}
													className="h-auto max-w-full rounded-lg border border-border"
												/>
											))}
										</div>
									) : null}
								</li>
							))}
						</ul>
					) : null}
					{update.fixed.length > 0 ? (
						<div className="flex flex-col gap-1">
							<p className="text-sm font-semibold text-text">{copy.fixed}</p>
							<ul className="list-disc pl-5 text-sm text-text-muted">
								{update.fixed.map((fix) => (
									<li key={fix.en}>{fix[locale]}</li>
								))}
							</ul>
						</div>
					) : null}
				</section>
			))}
		</div>
	);
}
