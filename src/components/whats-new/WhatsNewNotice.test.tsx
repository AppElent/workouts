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
const ALL = ["new:Trainen op je Apple Watch", "fixed:Gerepareerd"];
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
	fetchMock.mockResolvedValue(Response.json(feed));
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
	show("nl");
	await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
	await settle();
	expect(screen.queryByRole("dialog")).toBeNull();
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

it("skips the notice when storage refuses", () => {
	vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
		throw new DOMException("denied", "SecurityError");
	});
	show();
	expect(fetchMock).not.toHaveBeenCalled();
	vi.restoreAllMocks();
});
