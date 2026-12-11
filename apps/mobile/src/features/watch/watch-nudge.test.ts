/** The phone tells the watch that something changed (APP-1183). */
import type { ConvexReactClient } from "convex/react";
import { makeFunctionReference } from "convex/server";
import { AppState } from "react-native";
import { updateWatchContext } from "../../../modules/watch-connectivity";
import { noteChange, onChange } from "../../convex/changes";
import { instrumentConvexClient } from "../../observability/convex";
import {
	changeWatchSettings,
	forgetWatchSession,
	nudgeOnChanges,
	nudgeWatch,
	resetWatchStoreForTests,
	syncWatch,
} from "./watch-pairing";

jest.mock("../../../modules/watch-connectivity", () => ({
	updateWatchContext: jest.fn(async () => "sent"),
	getWatchState: () => ({ supported: false }),
	addWatchStateListener: () => () => {},
}));
jest.mock("expo-crypto", () => ({
	randomUUID: () => "11111111-2222-3333-4444-555555555555",
}));
const mockStore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({
	getItemAsync: async (key: string) => mockStore.get(key) ?? null,
	setItemAsync: async (key: string, value: string) => {
		mockStore.set(key, value);
	},
	deleteItemAsync: async (key: string) => {
		mockStore.delete(key);
	},
}));

const send = jest.mocked(updateWatchContext);
const KEY = `fw_${"ab".repeat(32)}`;

async function pair() {
	await syncWatch({
		userId: "user_1",
		sessionId: "sess_1",
		locale: "nl",
		watch: {
			supported: true,
			activated: true,
			paired: true,
			watchAppInstalled: true,
			pending: false,
		},
		pair: async () => ({
			deviceId: "dev1",
			key: KEY,
			siteUrl: "https://x.convex.site",
		}),
	});
	send.mockClear();
}

beforeEach(() => {
	mockStore.clear();
	resetWatchStoreForTests();
	send.mockClear();
});

describe("nudgeWatch", () => {
	it("sends the stored pairing again", async () => {
		await pair();
		expect(await nudgeWatch("nl")).toBe(true);
		expect(send).toHaveBeenCalledTimes(1);
		expect(send).toHaveBeenCalledWith(
			expect.objectContaining({ deviceKey: KEY, locale: "nl" }),
		);
	});

	it("stays silent without a pairing, after Ontkoppelen and during sign-out", async () => {
		expect(await nudgeWatch("nl")).toBe(false);
		await pair();
		await changeWatchSettings({ unpaired: true });
		expect(await nudgeWatch("nl")).toBe(false);
		await changeWatchSettings({ unpaired: false });
		const signOut = forgetWatchSession(async () => null, "sess_1");
		expect(await nudgeWatch("nl")).toBe(false);
		await signOut;
		expect(send.mock.calls).toEqual([[{ unpaired: true }]]);
	});
});

describe("nudgeOnChanges", () => {
	let toBackground: () => void;
	let stop: () => void;
	const nudge = jest.fn(async () => true);

	beforeEach(() => {
		jest.useFakeTimers();
		nudge.mockClear();
		jest
			.spyOn(AppState, "addEventListener")
			.mockImplementation((_event, listener) => {
				toBackground = () => listener("background");
				return { remove: jest.fn() } as never;
			});
		stop = nudgeOnChanges(nudge);
	});
	afterEach(() => {
		stop();
		jest.useRealTimers();
		jest.restoreAllMocks();
	});

	it("sends writes that follow each other as one nudge", () => {
		noteChange("sets:log");
		jest.advanceTimersByTime(2_000);
		noteChange("strengthSessions:finish");
		jest.advanceTimersByTime(2_999);
		expect(nudge).not.toHaveBeenCalled();
		jest.advanceTimersByTime(1);
		expect(nudge).toHaveBeenCalledTimes(1);
	});

	it("does not wait when the app leaves the foreground", () => {
		toBackground();
		expect(nudge).not.toHaveBeenCalled();
		noteChange("nutritionDiary:apply");
		toBackground();
		expect(nudge).toHaveBeenCalledTimes(1);
		jest.advanceTimersByTime(10_000);
		expect(nudge).toHaveBeenCalledTimes(1);
	});

	it("leaves out writes the watch does not show", () => {
		for (const name of ["watch:pair", "nutritionDrafts:save"]) noteChange(name);
		jest.advanceTimersByTime(10_000);
		expect(nudge).not.toHaveBeenCalled();
	});
});

describe("the shared Convex client", () => {
	it("notes a write that succeeded, not one that failed", async () => {
		const noted = jest.fn();
		const stop = onChange(noted);
		const client = instrumentConvexClient({
			query: jest.fn(),
			mutation: jest.fn().mockResolvedValue("receipt"),
			action: jest
				.fn()
				.mockRejectedValue(
					Object.assign(new Error("no"), { name: "ConvexError", data: "no" }),
				),
		} as unknown as ConvexReactClient);
		await client.mutation(makeFunctionReference<"mutation">("sets:log"), {});
		await expect(
			client.action(
				makeFunctionReference<"action">("nutritionAi:estimate"),
				{},
			),
		).rejects.toThrow("no");
		stop();
		expect(noted.mock.calls).toEqual([["sets:log"]]);
	});
});
