// "Wat is er nieuw": Foundry's release notes, published on appelent.nl as a
// public feed (schema 1, appelent-site `content/whats-new/README.md`, "The
// feed"). The web app and the phone app read it for the list in their
// settings and for the once-per-version notice after an update (APP-1954).
//
// Reading is best effort: a failed fetch, a wrong shape or a newer schema
// yields `null`, and the apps then show nothing extra.
import type { Locale } from "./i18n";

export const WHATS_NEW_FEED_URL =
	"https://appelent.nl/apps/foundry/whats-new.json";

/** Schema 1: adding fields keeps it; anything else raises it. */
const SCHEMA_VERSION = 1;

export type WhatsNewText = Readonly<Record<Locale, string>>;

/** `web`, `app`, `testflight`, `store`, or `null` while not out yet. */
export type WhatsNewStage = "web" | "app" | "testflight" | "store";

export interface WhatsNewScreenshot {
	url: string;
	width: number;
	height: number;
	alt: WhatsNewText;
}

/**
 * A change's id in the feed (`<week file>#<n>`, APP-1984): it stays when the
 * change's text is edited. Absent in feeds from before ids.
 */
type WithId = { readonly id?: string };

/** A fix: its text, with its id when the feed has one. */
export type WhatsNewFix = WhatsNewText & WithId;

export interface WhatsNewItem extends WithId {
	title: WhatsNewText;
	body: WhatsNewText;
	screenshots: WhatsNewScreenshot[];
}

/** The changes of one day inside a release. */
export interface WhatsNewUpdate {
	/** `YYYY-MM-DD` */
	date: string;
	new: WhatsNewItem[];
	fixed: WhatsNewFix[];
}

export interface WhatsNewRelease {
	/** The version, or `web-YYYY-MM-DD` for a web-only release. */
	id: string;
	/** `null` for a web-only release. */
	version: string | null;
	/** Where it is out; `null` when not out yet or a stage this app has no name for. */
	stage: WhatsNewStage | null;
	/** Out somewhere, so Settings lists it (also for a stage added later). */
	listed: boolean;
	unreleased: boolean;
	/** `YYYY-MM-DD`: the newest update's date. */
	date: string;
	page: WhatsNewText;
	updates: WhatsNewUpdate[];
}

export interface WhatsNewFeed {
	page: WhatsNewText;
	/** Newest first. */
	releases: WhatsNewRelease[];
}

const STAGES: readonly string[] = ["web", "app", "testflight", "store"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
	typeof value === "object" && value !== null && !Array.isArray(value);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function text(value: unknown): WhatsNewText | null {
	if (!isObject(value)) return null;
	const { nl, en } = value;
	if (typeof nl !== "string" && typeof en !== "string") return null;
	// One language missing reads the other rather than dropping the item.
	const either = (typeof nl === "string" ? nl : en) as string;
	return {
		nl: typeof nl === "string" ? nl : either,
		en: typeof en === "string" ? en : either,
	};
}

function httpsUrl(value: unknown): string | null {
	if (typeof value !== "string") return null;
	try {
		return new URL(value).protocol === "https:" ? value : null;
	} catch {
		return null;
	}
}

function link(value: unknown): WhatsNewText | null {
	const page = text(value);
	if (!page) return null;
	const nl = httpsUrl(page.nl);
	const en = httpsUrl(page.en);
	return nl && en ? { nl, en } : null;
}

const positive = (value: unknown): value is number =>
	typeof value === "number" && Number.isFinite(value) && value > 0;

function screenshot(value: unknown): WhatsNewScreenshot | null {
	if (!isObject(value)) return null;
	const url = httpsUrl(value.url);
	const alt = text(value.alt);
	if (!url || !alt || !positive(value.width) || !positive(value.height))
		return null;
	return { url, width: value.width, height: value.height, alt };
}

/** `{ id }` when the value has a usable id, else nothing to spread. */
const idOf = (value: Json): WithId =>
	typeof value.id === "string" && value.id ? { id: value.id } : {};

function fix(value: unknown): WhatsNewFix | null {
	const fixText = text(value);
	return fixText && isObject(value) ? { ...fixText, ...idOf(value) } : null;
}

function item(value: unknown): WhatsNewItem | null {
	if (!isObject(value)) return null;
	const title = text(value.title);
	const body = text(value.body);
	if (!title || !body) return null;
	return {
		...idOf(value),
		title,
		body,
		screenshots: present(list(value.screenshots).map(screenshot)),
	};
}

function update(value: unknown): WhatsNewUpdate | null {
	if (!isObject(value) || typeof value.date !== "string") return null;
	if (!DATE.test(value.date)) return null;
	const items = present(list(value.new).map(item));
	const fixed = present(list(value.fixed).map(fix));
	if (items.length === 0 && fixed.length === 0) return null;
	return { date: value.date, new: items, fixed };
}

function release(value: unknown): WhatsNewRelease | null {
	if (!isObject(value) || typeof value.id !== "string") return null;
	if (typeof value.date !== "string" || !DATE.test(value.date)) return null;
	const page = link(value.page);
	if (!page) return null;
	const updates = present(list(value.updates).map(update));
	if (updates.length === 0) return null;
	const stage =
		typeof value.stage === "string" && STAGES.includes(value.stage)
			? (value.stage as WhatsNewStage)
			: null;
	return {
		id: value.id,
		version: typeof value.version === "string" ? value.version : null,
		stage,
		listed: typeof value.stage === "string",
		unreleased: value.unreleased === true,
		date: value.date,
		page,
		updates,
	};
}

function present<T>(values: (T | null)[]): T[] {
	return values.filter((value): value is T => value !== null);
}

/**
 * The feed, or `null` when it is not schema 1 or has no page link. Releases,
 * updates, items and screenshots that do not parse are left out, so one bad
 * entry never hides the rest.
 */
export function parseWhatsNewFeed(value: unknown): WhatsNewFeed | null {
	if (!isObject(value) || value.schemaVersion !== SCHEMA_VERSION) return null;
	const page = link(value.page);
	if (!page) return null;
	return { page, releases: present(list(value.releases).map(release)) };
}

/** The releases the settings list shows: those already out, newest first. */
export function listedReleases(feed: WhatsNewFeed): WhatsNewRelease[] {
	return feed.releases.filter((release) => release.listed);
}

/** The release of this app version, for the notice after an update. */
export function releaseForVersion(
	feed: WhatsNewFeed,
	version: string,
): WhatsNewRelease | null {
	return feed.releases.find((release) => release.version === version) ?? null;
}

/**
 * What the app does at launch about the notice, given the version it last
 * noted on this device (`seen`) and its own version:
 *
 * - `remember`: nothing was noted (a fresh install or the first launch with
 *   this feature). Note the version without a notice: a new user has no
 *   update to read about.
 * - `none`: this version was already noted.
 * - `check`: the app was updated. Fetch the feed and, when it has this
 *   version's release, show it and note the version. When the fetch fails or
 *   the release is not published yet, note nothing, so a later launch tries
 *   again.
 */
export function whatsNewLaunchStep(
	seen: string | null,
	version: string,
): "remember" | "none" | "check" {
	if (seen === null) return "remember";
	return seen === version ? "none" : "check";
}

/**
 * A change's keys, the first being the one to note. A change with an id
 * (APP-1984) is keyed by it, so an edit to its text keeps the key. Without
 * one, a new item's Dutch title and body or a fix's Dutch text: unlike the
 * update dates (the day a week reached its stage, which moves when the
 * release gets a store build) and the release's stage, the text stays put
 * (APP-1968). The text key also counts for a change with an id, so a browser
 * that noted it before the feed had ids does not see it again.
 */
function keysOf(change: WithId, textKey: string): string[] {
	return change.id ? [`id:${change.id}`, textKey] : [textKey];
}
const itemKeys = (item: WhatsNewItem) =>
	keysOf(item, `new:${item.title.nl}\n${item.body.nl}`);
const fixKeys = (fix: WhatsNewFix) => keysOf(fix, `fixed:${fix.nl}`);

/** The key each change of a release notes. */
function changeKeys(release: WhatsNewRelease): string[] {
	return release.updates.flatMap((update) =>
		[...update.new.map(itemKeys), ...update.fixed.map(fixKeys)].map(
			([key]) => key as string,
		),
	);
}

/**
 * A release with only the changes none of whose keys is in `seen`, each once
 * (the same fix can sit under two dates of one release).
 */
function unseenPart(
	release: WhatsNewRelease,
	seen: ReadonlySet<string>,
): WhatsNewRelease | null {
	const shown = new Set(seen);
	const fresh = (keys: string[]) => {
		if (keys.some((key) => shown.has(key))) return false;
		for (const key of keys) shown.add(key);
		return true;
	};
	const updates = present(
		release.updates.map((update) => {
			const items = update.new.filter((item) => fresh(itemKeys(item)));
			const fixed = update.fixed.filter((fix) => fresh(fixKeys(fix)));
			return items.length || fixed.length
				? { ...update, new: items, fixed }
				: null;
		}),
	);
	return updates.length ? { ...release, updates } : null;
}

/** How many keys of unlisted releases a browser keeps, with the listed ones. */
export const WEB_SEEN_LIMIT = 500;

/**
 * The web app's notice (APP-1968). The web runs whatever is on `main`, so
 * every listed release is live there, often long before the app version
 * (`expo.version`, bumped per store build) names it. The web therefore
 * matches changes, not versions: given the change keys this browser has
 * seen (`null` when none were noted yet), it returns the newest listed
 * release that has changes not seen yet, trimmed to those, and the keys to
 * note afterwards: the ones seen before plus every listed change, so older
 * unseen releases are not shown later. Keys of a release that leaves the
 * listing stay (a release is unlisted while any of its weeks is pending and
 * listed again later) while all keys fit in `WEB_SEEN_LIMIT`; listed keys
 * always stay.
 *
 * A first visit (`seen` null) only notes the keys: a new user has no update
 * to read about. A change without an id whose Dutch text is edited later
 * shows once more.
 */
export function webWhatsNew(
	feed: WhatsNewFeed,
	seen: readonly string[] | null,
): { release: WhatsNewRelease | null; seen: string[] } {
	const live = listedReleases(feed);
	const current = live.flatMap(changeKeys);
	const known = new Set(seen ?? []);
	// Every listed key stays (dropping one would show it again); the cap only
	// trims keys of unlisted releases, oldest first.
	const listed = new Set(current);
	const unlisted = [...new Set((seen ?? []).filter((key) => !listed.has(key)))];
	const room = Math.max(0, WEB_SEEN_LIMIT - listed.size);
	// Oldest first (the feed is newest first), so a release that is unlisted
	// later sits after older ones and the cap drops the oldest.
	const next = [
		...(room ? unlisted.slice(-room) : []),
		...[...listed].reverse(),
	];
	if (seen === null) return { release: null, seen: next };
	for (const release of live) {
		const part = unseenPart(release, known);
		if (part) return { release: part, seen: next };
	}
	return { release: null, seen: next };
}

/** Fetches and parses the feed; `null` on any failure, never a throw. */
export async function fetchWhatsNewFeed({
	fetch: get = fetch,
	timeoutMs = 10_000,
}: {
	fetch?: typeof fetch;
	timeoutMs?: number;
} = {}): Promise<WhatsNewFeed | null> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		const response = await get(WHATS_NEW_FEED_URL, {
			signal: controller.signal,
			headers: { accept: "application/json" },
		});
		if (!response.ok) return null;
		return parseWhatsNewFeed(await response.json());
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
	}
}
