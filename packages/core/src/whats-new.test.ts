import { describe, expect, it, vi } from "vitest";
import {
	fetchWhatsNewFeed,
	listedReleases,
	parseWhatsNewFeed,
	releaseForVersion,
	WEB_SEEN_LIMIT,
	WHATS_NEW_FEED_URL,
	type WhatsNewFeed,
	webWhatsNew,
	whatsNewLaunchStep,
} from "./whats-new";

const page = (hash = "") => ({
	nl: `https://appelent.nl/apps/foundry/whats-new${hash}`,
	en: `https://appelent.nl/en/apps/foundry/whats-new${hash}`,
});

// The shape appelent.nl serves (schema 1), trimmed to what the tests need.
const feed = {
	schemaVersion: 1,
	app: "foundry",
	name: "Foundry",
	page: page(),
	releases: [
		{
			id: "1.2.0",
			version: "1.2.0",
			stage: null,
			unreleased: true,
			date: "2026-12-20",
			page: page("#release-1.2.0"),
			updates: [{ date: "2026-12-20", new: [], fixed: [{ nl: "a", en: "a" }] }],
		},
		{
			id: "1.1.0",
			version: "1.1.0",
			stage: "web",
			unreleased: true,
			date: "2026-12-11",
			page: page("#release-1.1.0"),
			futureField: "ignored",
			updates: [
				{
					date: "2026-12-11",
					new: [
						{
							title: {
								nl: "Trainen op je Apple Watch",
								en: "Train on your Apple Watch",
							},
							body: { nl: "Start een routine.", en: "Start a routine." },
							screenshots: [
								{
									url: "https://appelent.nl/assets/watch.webp",
									width: 645,
									height: 1400,
									alt: { nl: "Een horloge", en: "A watch" },
								},
								{
									url: "http://insecure.example/x.webp",
									width: 1,
									height: 1,
									alt: { nl: "x", en: "x" },
								},
								{
									url: "https://appelent.nl/assets/no-size.webp",
									alt: { nl: "x", en: "x" },
								},
							],
						},
						{ title: { nl: "Zonder tekst" } },
					],
					fixed: [{ nl: "Gerepareerd", en: "Fixed" }, "not text"],
				},
				{ date: "2026-12-05", new: [], fixed: [] },
			],
		},
		{
			id: "web-2026-11-30",
			version: null,
			stage: "web",
			unreleased: false,
			date: "2026-11-30",
			page: page("#release-web-2026-11-30"),
			updates: [
				{ date: "2026-11-30", new: [], fixed: [{ nl: "Alleen Nederlands" }] },
			],
		},
		{ id: "broken" },
		{
			id: "1.0.0",
			version: "1.0.0",
			stage: "testflight",
			unreleased: false,
			date: "2026-11-25",
			page: page("#release-1.0.0"),
			updates: [
				{ date: "2026-11-25", new: [], fixed: [{ nl: "Eerste", en: "First" }] },
			],
		},
	],
};

describe("parseWhatsNewFeed", () => {
	it("keeps the releases in feed order and drops what does not parse", () => {
		const parsed = parseWhatsNewFeed(feed);
		expect(parsed?.page).toEqual(page());
		expect(parsed?.releases.map((release) => release.id)).toEqual([
			"1.2.0",
			"1.1.0",
			"web-2026-11-30",
			"1.0.0",
		]);
		const [, watch] = parsed?.releases ?? [];
		expect(watch?.stage).toBe("web");
		// The empty update of 5 Dec is left out.
		expect(watch?.updates).toHaveLength(1);
		const [update] = watch?.updates ?? [];
		expect(update?.new.map((item) => item.title.en)).toEqual([
			"Train on your Apple Watch",
		]);
		// Only https screenshots with a size stay.
		expect(update?.new[0]?.screenshots).toEqual([
			{
				url: "https://appelent.nl/assets/watch.webp",
				width: 645,
				height: 1400,
				alt: { nl: "Een horloge", en: "A watch" },
			},
		]);
		expect(update?.fixed).toEqual([{ nl: "Gerepareerd", en: "Fixed" }]);
	});

	it("reads the other language when one is missing", () => {
		const web = parseWhatsNewFeed(feed)?.releases[2];
		expect(web?.version).toBeNull();
		expect(web?.updates[0]?.fixed).toEqual([
			{ nl: "Alleen Nederlands", en: "Alleen Nederlands" },
		]);
	});

	it("keeps a change's id and ignores one that is not text", () => {
		const parsed = parseWhatsNewFeed({
			...feed,
			releases: [
				{
					...feed.releases[1],
					updates: [
						{
							date: "2026-12-11",
							new: [
								{
									id: "2026-W50#1",
									title: { nl: "Een", en: "One" },
									body: { nl: "Tekst.", en: "Text." },
								},
								{
									id: 7,
									title: { nl: "Twee", en: "Two" },
									body: { nl: "Tekst.", en: "Text." },
								},
							],
							fixed: [
								{ id: "2026-W50#3", nl: "Opgelost", en: "Fixed" },
								{ id: "", nl: "Ook", en: "Too" },
							],
						},
					],
				},
			],
		});
		const [update] = parsed?.releases[0]?.updates ?? [];
		expect(update?.new.map((item) => item.id)).toEqual([
			"2026-W50#1",
			undefined,
		]);
		expect(update?.fixed).toEqual([
			{ id: "2026-W50#3", nl: "Opgelost", en: "Fixed" },
			{ nl: "Ook", en: "Too" },
		]);
	});

	it("refuses another schema or a feed without a page", () => {
		expect(parseWhatsNewFeed({ ...feed, schemaVersion: 2 })).toBeNull();
		expect(parseWhatsNewFeed({ ...feed, page: undefined })).toBeNull();
		expect(
			parseWhatsNewFeed({
				...feed,
				page: { nl: "javascript:alert(1)", en: "x" },
			}),
		).toBeNull();
		expect(parseWhatsNewFeed("nope")).toBeNull();
		expect(parseWhatsNewFeed(null)).toBeNull();
	});
});

describe("listedReleases", () => {
	it("lists only the releases that are out", () => {
		const parsed = parseWhatsNewFeed(feed);
		if (!parsed) throw new Error("feed");
		expect(listedReleases(parsed).map((release) => release.id)).toEqual([
			"1.1.0",
			"web-2026-11-30",
			"1.0.0",
		]);
	});

	it("still lists a release out on a stage this app does not know", () => {
		const parsed = parseWhatsNewFeed({
			...feed,
			releases: feed.releases.map((release) =>
				release.id === "1.0.0" ? { ...release, stage: "play" } : release,
			),
		});
		const listed =
			parsed && listedReleases(parsed).find((r) => r.id === "1.0.0");
		expect(listed?.stage).toBeNull();
		expect(listed?.listed).toBe(true);
	});
});

describe("releaseForVersion", () => {
	it("finds the app version's release", () => {
		const parsed = parseWhatsNewFeed(feed);
		if (!parsed) throw new Error("feed");
		expect(releaseForVersion(parsed, "1.0.0")?.id).toBe("1.0.0");
		expect(releaseForVersion(parsed, "9.9.9")).toBeNull();
	});
});

describe("whatsNewLaunchStep", () => {
	it("remembers a first launch, skips a seen version and checks an update", () => {
		expect(whatsNewLaunchStep(null, "1.0.0")).toBe("remember");
		expect(whatsNewLaunchStep("1.0.0", "1.0.0")).toBe("none");
		expect(whatsNewLaunchStep("1.0.0", "1.1.0")).toBe("check");
	});
});

describe("webWhatsNew", () => {
	const parsed = parseWhatsNewFeed(feed) as WhatsNewFeed;
	const everything = webWhatsNew(parsed, null).seen;
	// Each of the 1.1.0 web release's changes lands on the web on its own day.
	const withWeek = (week: {
		date: string;
		new: unknown[];
		fixed: unknown[];
	}): WhatsNewFeed =>
		parseWhatsNewFeed({
			...feed,
			releases: feed.releases.map((release) =>
				release.id === "1.1.0"
					? {
							...release,
							date: week.date,
							updates: [week, ...(release.updates ?? [])],
						}
					: release,
			),
		}) as WhatsNewFeed;

	it("only notes the listed changes on a first visit", () => {
		expect(webWhatsNew(parsed, null)).toEqual({
			release: null,
			seen: [
				"fixed:Eerste",
				"fixed:Alleen Nederlands",
				"fixed:Gerepareerd",
				"new:Trainen op je Apple Watch\nStart een routine.",
			],
		});
	});

	it("shows a web change that is not in the app version yet, once", () => {
		const later = withWeek({
			date: "2026-12-18",
			new: [
				{
					title: { nl: "Supersets", en: "Supersets" },
					body: { nl: "Wissel af.", en: "Alternate." },
				},
			],
			fixed: [{ nl: "Sneller laden", en: "Loads faster" }],
		});
		const first = webWhatsNew(later, everything);
		expect(first.release?.id).toBe("1.1.0");
		expect(first.release?.updates).toEqual([
			{
				date: "2026-12-18",
				new: [
					{
						title: { nl: "Supersets", en: "Supersets" },
						body: { nl: "Wissel af.", en: "Alternate." },
						screenshots: [],
					},
				],
				fixed: [{ nl: "Sneller laden", en: "Loads faster" }],
			},
		]);
		expect(webWhatsNew(later, first.seen).release).toBeNull();
	});

	it("does not show changes again when their release moves stage and date", () => {
		const moved = parseWhatsNewFeed({
			...feed,
			releases: feed.releases.map((release) =>
				release.id === "1.1.0"
					? {
							...release,
							stage: "testflight",
							date: "2027-01-10",
							updates: (release.updates ?? []).map((update) => ({
								...update,
								date: "2027-01-10",
							})),
						}
					: release,
			),
		}) as WhatsNewFeed;
		expect(webWhatsNew(moved, everything).release).toBeNull();
	});

	it("leaves out releases that are not out and keeps keys of unlisted ones", () => {
		const result = webWhatsNew(parsed, ["fixed:Oud", ...everything]);
		expect(result.release).toBeNull();
		expect(result.seen).toEqual(["fixed:Oud", ...everything]);
		// 1.2.0 is not out yet (stage null): its fix is never shown or noted.
		expect(result.seen).not.toContain("fixed:a");
	});

	it("does not replay a release that is unlisted for a while (web, null, web)", () => {
		const pending = parseWhatsNewFeed({
			...feed,
			releases: feed.releases.map((release) =>
				release.id === "1.1.0" ? { ...release, stage: null } : release,
			),
		}) as WhatsNewFeed;
		const away = webWhatsNew(pending, everything);
		expect(away.release).toBeNull();
		expect(webWhatsNew(parsed, away.seen).release).toBeNull();
	});

	it("tells apart new items with the same title", () => {
		const twin = withWeek({
			date: "2026-12-18",
			new: [
				{
					title: {
						nl: "Trainen op je Apple Watch",
						en: "Train on your Apple Watch",
					},
					body: { nl: "Nu ook met hartslag.", en: "Now with heart rate." },
				},
			],
			fixed: [],
		});
		const result = webWhatsNew(twin, everything);
		expect(result.release?.updates.map((u) => u.date)).toEqual(["2026-12-18"]);
	});

	it("caps the keys it keeps, dropping unlisted ones first", () => {
		const old = Array.from({ length: WEB_SEEN_LIMIT }, (_, i) => `fixed:${i}`);
		const result = webWhatsNew(parsed, [...everything, ...old]);
		expect(result.seen).toHaveLength(WEB_SEEN_LIMIT);
		expect(result.seen.slice(-everything.length)).toEqual(everything);
		expect(result.release).toBeNull();
	});

	it("keeps every listed key when the listing alone is over the cap", () => {
		const big = parseWhatsNewFeed({
			...feed,
			releases: feed.releases.map((release) =>
				release.id === "1.1.0"
					? {
							...release,
							updates: [
								{
									date: "2026-12-11",
									new: [],
									fixed: Array.from(
										{ length: WEB_SEEN_LIMIT + 10 },
										(_, i) => ({
											nl: `fix ${i}`,
											en: `fix ${i}`,
										}),
									),
								},
							],
						}
					: release,
			),
		}) as WhatsNewFeed;
		const first = webWhatsNew(big, ["fixed:Oud"]);
		expect(first.seen).not.toContain("fixed:Oud");
		expect(first.seen).toContain("fixed:fix 0");
		expect(webWhatsNew(big, first.seen).release).toBeNull();
	});

	it("shows a fix that sits under two dates of a release once", () => {
		const again = parseWhatsNewFeed({
			...feed,
			releases: feed.releases.map((release) =>
				release.id === "1.1.0"
					? {
							...release,
							updates: [
								{
									date: "2026-12-18",
									new: [],
									fixed: [{ nl: "Dubbel", en: "Twice" }],
								},
								{
									date: "2026-12-11",
									new: [],
									fixed: [{ nl: "Dubbel", en: "Twice" }],
								},
							],
						}
					: release,
			),
		}) as WhatsNewFeed;
		const result = webWhatsNew(again, everything);
		expect(result.release?.updates).toEqual([
			{ date: "2026-12-18", new: [], fixed: [{ nl: "Dubbel", en: "Twice" }] },
		]);
	});

	it("drops the oldest unlisted keys first at the cap", () => {
		const filler = Array.from(
			{ length: WEB_SEEN_LIMIT - 3 },
			(_, i) => `fixed:oud ${i}`,
		);
		// 1.1.0 (newer) and 1.0.0 (older) both drop out of the listing.
		const without = parseWhatsNewFeed({
			...feed,
			releases: feed.releases.map((release) =>
				release.id === "1.1.0" || release.id === "1.0.0"
					? { ...release, stage: null }
					: release,
			),
		}) as WhatsNewFeed;
		const away = webWhatsNew(without, [...filler, ...everything]);
		expect(away.seen).toContain(
			"new:Trainen op je Apple Watch\nStart een routine.",
		);
		expect(away.seen).toContain("fixed:Gerepareerd");
		expect(away.seen).toContain("fixed:Eerste");
		expect(away.seen).not.toContain("fixed:oud 0");
		expect(webWhatsNew(parsed, away.seen).release).toBeNull();
	});

	describe("with change ids (APP-1984)", () => {
		// The 1.1.0 release's changes, as the feed serves them with ids.
		const withIds = (
			title = "Trainen op je Apple Watch",
			fix = "Gerepareerd",
			extra: unknown[] = [],
		): WhatsNewFeed =>
			parseWhatsNewFeed({
				...feed,
				releases: feed.releases.map((release) =>
					release.id === "1.1.0"
						? {
								...release,
								updates: [
									{
										date: "2026-12-11",
										new: [
											{
												id: "2026-W50#1",
												title: { nl: title, en: "Train" },
												body: { nl: "Start een routine.", en: "Start." },
											},
											...extra,
										],
										fixed: [{ id: "2026-W50#2", nl: fix, en: "Fixed" }],
									},
								],
							}
						: release,
				),
			}) as WhatsNewFeed;

		it("does not show a change again when its text is edited", () => {
			const before = webWhatsNew(withIds(), null).seen;
			expect(before).toContain("id:2026-W50#1");
			expect(before).toContain("id:2026-W50#2");
			const edited = withIds("Trainen met je Apple Watch", "Hersteld");
			expect(webWhatsNew(edited, before).release).toBeNull();
		});

		it("counts a change noted by its text before the feed had ids", () => {
			const result = webWhatsNew(withIds(), everything);
			expect(result.release).toBeNull();
			expect(result.seen).toContain("id:2026-W50#1");
			expect(result.seen).toContain("id:2026-W50#2");
			// Once noted by id, an edit to the text stays quiet too.
			const edited = withIds("Trainen met je Apple Watch", "Hersteld");
			expect(webWhatsNew(edited, result.seen).release).toBeNull();
		});

		it("shows a new change with an id once", () => {
			const before = webWhatsNew(withIds(), null).seen;
			const added = withIds(undefined, undefined, [
				{
					id: "2026-W51#1",
					title: { nl: "Supersets", en: "Supersets" },
					body: { nl: "Wissel af.", en: "Alternate." },
				},
			]);
			const first = webWhatsNew(added, before);
			expect(first.release?.updates[0]?.new.map((item) => item.id)).toEqual([
				"2026-W51#1",
			]);
			expect(first.release?.updates[0]?.fixed).toEqual([]);
			expect(webWhatsNew(added, first.seen).release).toBeNull();
		});
	});

	it("shows the newest release with unseen changes and notes them all", () => {
		const result = webWhatsNew(parsed, ["fixed:Eerste"]);
		expect(result.release?.id).toBe("1.1.0");
		expect(result.seen).toEqual(everything);
	});
});

describe("fetchWhatsNewFeed", () => {
	it("fetches and parses the feed", async () => {
		const get = vi.fn(async () => Response.json(feed));
		const parsed = await fetchWhatsNewFeed({ fetch: get });
		expect(get).toHaveBeenCalledWith(WHATS_NEW_FEED_URL, expect.anything());
		expect(parsed?.releases).toHaveLength(4);
	});

	it("returns null when offline, on an error status or on bad JSON", async () => {
		const offline = vi.fn(async () => {
			throw new TypeError("Network request failed");
		});
		expect(await fetchWhatsNewFeed({ fetch: offline })).toBeNull();
		const missing = vi.fn(async () => new Response("", { status: 404 }));
		expect(await fetchWhatsNewFeed({ fetch: missing })).toBeNull();
		const garbled = vi.fn(async () => new Response("{"));
		expect(await fetchWhatsNewFeed({ fetch: garbled })).toBeNull();
	});

	it("gives up after the timeout", async () => {
		const hang = vi.fn(
			(_url: string | URL | Request, init?: RequestInit) =>
				new Promise<Response>((_resolve, reject) => {
					init?.signal?.addEventListener("abort", () =>
						reject(new DOMException("Aborted", "AbortError")),
					);
				}),
		);
		expect(await fetchWhatsNewFeed({ fetch: hang, timeoutMs: 5 })).toBeNull();
	});
});
