// The privacy policy and support page live on appelent.nl, one for every
// AppElent app (APP-630). The web app's old /privacy and /support answer 301
// there; the web and the phone app link there directly.
import {
	DEFAULT_LOCALE,
	type Locale,
	resolveLocale,
	SUPPORTED_LOCALES,
} from "./i18n";

export type LegalPage = "privacy" | "support";

const SITE = "https://appelent.nl";
/** This app's section in the shared policy, `#app-<id>`. */
const APP_SECTION = "app-foundry";

/** appelent.nl's page in the given language: Dutch at the root, English under /en. */
export function legalPageUrl(page: LegalPage, locale: Locale): string {
	const prefix = locale === "nl" ? "" : "/en";
	const hash = page === "privacy" ? `#${APP_SECTION}` : "";
	return `${SITE}${prefix}/${page}${hash}`;
}

const LEGAL_PATHS: Record<string, LegalPage> = {
	"/privacy": "privacy",
	"/support": "support",
};

/**
 * The 301 for an old /privacy or /support request, in the visitor's language
 * (the `lang` cookie, then Accept-Language), or null for any other request.
 */
export function legalRedirect(request: Request): Response | null {
	if (request.method !== "GET" && request.method !== "HEAD") return null;
	const path = new URL(request.url).pathname.replace(/\/+$/, "");
	const page = LEGAL_PATHS[path];
	if (!page) return null;
	const cookie = request.headers
		.get("cookie")
		?.split(/;\s*/)
		.find((entry) => entry.startsWith("lang="))
		?.slice("lang=".length);
	const locale = resolveLocale(
		SUPPORTED_LOCALES,
		DEFAULT_LOCALE,
		cookie,
		request.headers.get("accept-language") ?? undefined,
	);
	return new Response(null, {
		status: 301,
		headers: {
			Location: legalPageUrl(page, locale),
			"Cache-Control": "private, max-age=86400",
			Vary: "Cookie, Accept-Language",
		},
	});
}
