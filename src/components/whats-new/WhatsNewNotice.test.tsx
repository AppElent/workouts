import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LocaleProvider } from "#/lib/i18n";
import { WhatsNewNotice } from "./WhatsNewNotice";

const SEEN = "foundry:whats-new-seen";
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

function show(version: string, locale: "en" | "nl" = "en") {
	return render(
		<LocaleProvider initialLocale={locale}>
			<WhatsNewNotice version={version} />
		</LocaleProvider>,
	);
}

it("only notes the version on a first visit", () => {
	show("1.1.0");
	expect(window.localStorage.getItem(SEEN)).toBe("1.1.0");
	expect(fetchMock).not.toHaveBeenCalled();
	expect(screen.queryByRole("dialog")).toBeNull();
});

it("shows nothing again for a version already seen", () => {
	window.localStorage.setItem(SEEN, "1.1.0");
	show("1.1.0");
	expect(fetchMock).not.toHaveBeenCalled();
});

it("shows this version's release once after an update, in the app's language", async () => {
	window.localStorage.setItem(SEEN, "1.0.0");
	fetchMock.mockResolvedValue(Response.json(feed));
	show("1.1.0", "nl");
	expect(
		await screen.findByRole("dialog", { name: "Nieuw in Foundry 1.1.0" }),
	).toBeTruthy();
	expect(screen.getByText("Trainen op je Apple Watch")).toBeTruthy();
	const shot = screen.getByRole("img", { name: "Een horloge" });
	expect(shot.getAttribute("width")).toBe("645");
	expect(shot.getAttribute("height")).toBe("1400");
	expect(
		screen
			.getByRole("link", { name: "Alle updates op appelent.nl" })
			.getAttribute("href"),
	).toBe(page("#release-1.1.0").nl);
	expect(window.localStorage.getItem(SEEN)).toBe("1.1.0");
});

it("shows nothing and keeps checking when the fetch fails or the release is missing", async () => {
	window.localStorage.setItem(SEEN, "1.0.0");
	fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
	const offline = show("1.1.0");
	await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
	offline.unmount();
	fetchMock.mockResolvedValueOnce(Response.json(feed));
	show("1.2.0");
	await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
	await new Promise((resolve) => setTimeout(resolve, 0));
	expect(screen.queryByRole("dialog")).toBeNull();
	expect(window.localStorage.getItem(SEEN)).toBe("1.0.0");
});
