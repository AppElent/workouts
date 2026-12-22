import { router } from "expo-router";
import {
	act,
	cleanup,
	fireEvent,
	screen,
	waitFor,
} from "expo-router/testing-library";
import * as WebBrowser from "expo-web-browser";
import { Text } from "react-native";
import * as WhatsNewRoute from "../../../app/(app)/whats-new";
import * as WhatsNewReleaseRoute from "../../../app/(app)/whats-new-release";
import {
	DEVICE_KEYS,
	readLocal,
	removeLocal,
	writeLocal,
} from "../../local-store/local-store";
import { renderApp } from "../../test-support/render-app";
import {
	resetWhatsNewPromptForTests,
	useWhatsNewPrompt,
} from "./use-whats-new-prompt";
import * as feedModule from "./whats-new-feed";

jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));

const page = (hash = "") => ({
	nl: `https://appelent.nl/apps/foundry/whats-new${hash}`,
	en: `https://appelent.nl/en/apps/foundry/whats-new${hash}`,
});
const feed = {
	schemaVersion: 1,
	page: page(),
	releases: [
		{
			id: "1.2.0",
			version: "1.2.0",
			stage: null,
			unreleased: true,
			date: "2026-12-20",
			page: page("#release-1.2.0"),
			updates: [
				{
					date: "2026-12-20",
					new: [],
					fixed: [{ nl: "Later", en: "Not out yet" }],
				},
			],
		},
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
					fixed: [{ nl: "Gerepareerd", en: "Fixed the rest timer" }],
				},
			],
		},
		{
			id: "1.0.0",
			version: "1.0.0",
			stage: "testflight",
			unreleased: false,
			date: "2026-11-25",
			page: page("#release-1.0.0"),
			updates: [
				{
					date: "2026-11-25",
					new: [],
					fixed: [{ nl: "Eerste", en: "First release" }],
				},
			],
		},
	],
};

const routes = {
	index: {
		default: function Home() {
			useWhatsNewPrompt();
			return <Text>Home tab</Text>;
		},
	},
	"whats-new": WhatsNewRoute,
	"whats-new-release": WhatsNewReleaseRoute,
	"first-run": () => <Text>First run</Text>,
};

const fetchMock = jest.fn();
const realFetch = global.fetch;
let version = "1.1.0";

beforeEach(() => {
	feedModule.resetWhatsNewFeedForTests();
	resetWhatsNewPromptForTests();
	removeLocal(DEVICE_KEYS.whatsNewSeen);
	fetchMock.mockReset();
	global.fetch = fetchMock as unknown as typeof fetch;
	version = "1.1.0";
	jest.spyOn(feedModule, "appVersion").mockImplementation(() => version);
});

afterEach(() => {
	global.fetch = realFetch;
	jest.restoreAllMocks();
});

const serve = () =>
	fetchMock.mockResolvedValue({ ok: true, json: async () => feed });
const seen = (value: string) =>
	writeLocal(DEVICE_KEYS.whatsNewSeen, JSON.stringify(value));

describe("what's new after an update", () => {
	it("only notes the version on a fresh install", async () => {
		await renderApp("/", routes);
		expect(await screen.findByText("Home tab")).toBeTruthy();
		expect(fetchMock).not.toHaveBeenCalled();
		expect(readLocal(DEVICE_KEYS.whatsNewSeen)).toBe('"1.1.0"');
	});

	it("shows the installed version's release once", async () => {
		seen("1.0.0");
		serve();
		const app = await renderApp("/", routes);

		expect(await screen.findByText("New in Foundry 1.1.0")).toBeTruthy();
		expect(app.getPathname()).toBe("/whats-new-release");
		expect(screen.getByText("Train on your Apple Watch")).toBeTruthy();
		expect(screen.getByLabelText("A watch")).toBeTruthy();
		expect(readLocal(DEVICE_KEYS.whatsNewSeen)).toBe('"1.1.0"');

		await fireEvent.press(screen.getByRole("button", { name: "Close" }));
		await waitFor(() => expect(app.getPathname()).toBe("/"));

		await cleanup();
		resetWhatsNewPromptForTests();
		await renderApp("/", routes);
		expect(await screen.findByText("Home tab")).toBeTruthy();
		expect(screen.queryByText("New in Foundry 1.1.0")).toBeNull();
	});

	it("waits for a later launch when the feed arrives past a tab root", async () => {
		seen("1.0.0");
		let respond: (value: unknown) => void = () => {};
		fetchMock.mockReturnValue(
			new Promise((resolve) => {
				respond = resolve;
			}),
		);
		const app = await renderApp("/", routes);
		expect(await screen.findByText("Home tab")).toBeTruthy();
		await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

		await act(async () => {
			router.push("/first-run");
		});
		expect(await screen.findByText("First run")).toBeTruthy();
		await act(async () => {
			respond({ ok: true, json: async () => feed });
		});

		expect(app.getPathname()).toBe("/first-run");
		expect(screen.queryByText("New in Foundry 1.1.0")).toBeNull();
		expect(readLocal(DEVICE_KEYS.whatsNewSeen)).toBe('"1.0.0"');
	});

	it("shows nothing offline and tries again next launch", async () => {
		seen("1.0.0");
		fetchMock.mockRejectedValue(new TypeError("Network request failed"));
		await renderApp("/", routes);

		expect(await screen.findByText("Home tab")).toBeTruthy();
		await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
		expect(screen.queryByText("New in Foundry 1.1.0")).toBeNull();
		expect(readLocal(DEVICE_KEYS.whatsNewSeen)).toBe('"1.0.0"');
	});

	it("waits while the feed has no release for this version", async () => {
		seen("1.1.0");
		version = "1.3.0";
		serve();
		await renderApp("/", routes);

		await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
		expect(screen.queryByText("New in Foundry 1.3.0")).toBeNull();
		expect(readLocal(DEVICE_KEYS.whatsNewSeen)).toBe('"1.1.0"');
	});
});

describe("Profile › What's new", () => {
	it("lists the releases that are out, newest first, with the feed's page", async () => {
		serve();
		await renderApp("/whats-new", routes);

		expect(await screen.findByText("Version 1.1.0")).toBeTruthy();
		expect(screen.getByText("Version 1.0.0")).toBeTruthy();
		expect(screen.queryByText("Version 1.2.0")).toBeNull();
		expect(screen.getByText("On the website · 11 December 2026")).toBeTruthy();
		expect(screen.getByText("• Fixed the rest timer")).toBeTruthy();

		await fireEvent.press(
			screen.getByRole("button", { name: "All updates on appelent.nl" }),
		);
		expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith(page().en);
	});

	it("says so when the feed cannot be loaded", async () => {
		fetchMock.mockRejectedValue(new TypeError("Network request failed"));
		await renderApp("/whats-new", routes);

		expect(await screen.findByText(/can't be loaded right now/)).toBeTruthy();
	});
});
