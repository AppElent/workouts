import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LocaleProvider } from "#/lib/i18n";
import { WhatsNewNotice } from "./WhatsNewNotice";

const SEEN = "foundry:whats-new-seen-changes";
const OLD_SEEN = "foundry:whats-new-seen";
const page = (hash = "") => ({
	nl: `https://appelent.nl/apps/foundry/whats-new${hash}`,
	en: `https://appelent.nl/en/apps/foundry/whats-new${hash}`,
});
const feed = {
	schemaVersion: 1,
	page: page(),
	releases: [
		{
			id: "1.1.0",
			version: "1.1.0",
			stage: "web",
			unreleased: true,
			date: "2026-12-11",
			page: page("#release-1.1.0"),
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
							],
						},
					],
					fixed: [{ nl: "Gerepareerd", en: "Fixed it" }],
				},
			],
		},
	],
};

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
	window.localStorage.clear();
	fetchMock.mockReset();
	vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

function show(locale: "en" | "nl" = "en") {
	return render(
		<LocaleProvider initialLocale={locale}>
			<WhatsNewNotice />
		</LocaleProvider>,
	);
}

const seen = () => JSON.parse(window.localStorage.getItem(SEEN) ?? "null");
const ALL = [
	"fixed:Gerepareerd",
	"new:Trainen op je Apple Watch\nStart een routine.",
];
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

it("only notes the live changes on a first visit", async () => {
	window.localStorage.setItem(OLD_SEEN, "1.0.0");
	fetchMock.mockResolvedValue(Response.json(feed));
	show();
	await waitFor(() => expect(seen()).toEqual(ALL));
	expect(screen.queryByRole("dialog")).toBeNull();
	expect(window.localStorage.getItem(OLD_SEEN)).toBeNull();
});

it("shows a web change once while the app version is still the store version", async () => {
	window.localStorage.setItem(SEEN, JSON.stringify(["fixed:Gerepareerd"]));
	// A fresh body per fetch: the remount below must really read the feed.
	fetchMock.mockImplementation(async () => Response.json(feed));
	const first = show("nl");
	expect(
		await screen.findByRole("dialog", { name: "Nieuw in Foundry" }),
	).toBeTruthy();
	expect(screen.getByText("Trainen op je Apple Watch")).toBeTruthy();
	// Only what this browser has not seen: the fix was noted before.
	expect(screen.queryByText("Gerepareerd")).toBeNull();
	const shot = screen.getByRole("img", { name: "Een horloge" });
	expect(shot.getAttribute("width")).toBe("645");
	expect(shot.getAttribute("height")).toBe("1400");
	expect(
		screen
			.getByRole("link", { name: "Alle updates op appelent.nl" })
			.getAttribute("href"),
	).toBe(page("#release-1.1.0").nl);
	expect(seen()).toEqual(ALL);

	first.unmount();
	const setItem = vi.spyOn(Storage.prototype, "setItem");
	show("nl");
	// The feed was read and noted again, and nothing new showed.
	await waitFor(() =>
		expect(setItem).toHaveBeenCalledWith(SEEN, JSON.stringify(ALL)),
	);
	await settle();
	expect(screen.queryByRole("dialog")).toBeNull();
	vi.restoreAllMocks();
});

it("does not show what another tab noted while the feed loaded", async () => {
	window.localStorage.setItem(SEEN, JSON.stringify(["fixed:Gerepareerd"]));
	fetchMock.mockImplementation(async () => {
		// Another tab shows the notice and notes everything first.
		window.localStorage.setItem(SEEN, JSON.stringify(ALL));
		return Response.json(feed);
	});
	show();
	await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
	await settle();
	expect(screen.queryByRole("dialog")).toBeNull();
});

it("reads, decides and notes under a lock shared by the site's tabs", async () => {
	window.localStorage.setItem(SEEN, JSON.stringify(["fixed:Gerepareerd"]));
	fetchMock.mockImplementation(async () => Response.json(feed));
	const inside: unknown[] = [];
	const request = vi.fn(async (_name: string, step: () => void) => {
		step();
		// The keys were noted inside the lock, before it is let go.
		inside.push(seen());
	});
	vi.stubGlobal("navigator", { ...navigator, locks: { request } });
	show();
	expect(
		await screen.findByRole("dialog", { name: "New in Foundry" }),
	).toBeTruthy();
	expect(request).toHaveBeenCalledWith(
		"foundry:whats-new",
		expect.any(Function),
	);
	expect(inside).toEqual([ALL]);
});

it("shows nothing and notes nothing when the fetch fails", async () => {
	window.localStorage.setItem(SEEN, JSON.stringify([]));
	fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
	show();
	await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
	await settle();
	expect(screen.queryByRole("dialog")).toBeNull();
	expect(seen()).toEqual([]);
});

it("shows nothing when storage refuses to note what it would show", async () => {
	window.localStorage.setItem(SEEN, JSON.stringify(["fixed:Gerepareerd"]));
	fetchMock.mockImplementation(async () => Response.json(feed));
	const setItem = vi
		.spyOn(Storage.prototype, "setItem")
		.mockImplementation(() => {
			throw new DOMException("full", "QuotaExceededError");
		});
	show();
	await waitFor(() => expect(setItem).toHaveBeenCalled());
	await settle();
	expect(screen.queryByRole("dialog")).toBeNull();
	vi.restoreAllMocks();
});

it("skips the notice when storage refuses to read", () => {
	vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
		throw new DOMException("denied", "SecurityError");
	});
	show();
	expect(fetchMock).not.toHaveBeenCalled();
	vi.restoreAllMocks();
});
