import * as SecureStore from "expo-secure-store";
import { updateWatchContext } from "../../../modules/watch-connectivity";
import {
	changeWatchSettings,
	forgetWatchSession,
	readPairing,
	resetWatchStoreForTests,
	syncWatch,
	unpairWatch,
} from "./watch-pairing";

jest.mock("../../../modules/watch-connectivity", () => ({
	updateWatchContext: jest.fn(async () => "sent"),
	getWatchState: () => ({ supported: false }),
	addWatchStateListener: () => () => {},
}));
jest.mock("expo-crypto", () => ({
	randomUUID: jest.fn(() => "11111111-2222-3333-4444-555555555555"),
}));
const mockStore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({
	getItemAsync: jest.fn(async (key: string) => mockStore.get(key) ?? null),
	setItemAsync: jest.fn(async (key: string, value: string) => {
		mockStore.set(key, value);
	}),
	deleteItemAsync: jest.fn(async (key: string) => {
		mockStore.delete(key);
	}),
}));

const send = jest.mocked(updateWatchContext);
const KEY = `fw_${"ab".repeat(32)}`;
const KEY2 = `fw_${"cd".repeat(32)}`;
const WATCH = {
	supported: true,
	activated: true,
	paired: true,
	watchAppInstalled: true,
	pending: false,
} as const;
const NO_WATCH = { ...WATCH, paired: false, watchAppInstalled: false };

function pairAnswer(key = KEY, deviceId = "dev1") {
	return jest.fn(async () => ({
		deviceId,
		key,
		siteUrl: "https://x.convex.site",
	}));
}

const base = {
	userId: "user_1",
	sessionId: "sess_1",
	locale: "nl" as const,
	watch: WATCH,
	now: 1_000_000,
};

beforeEach(() => {
	mockStore.clear();
	send.mockClear();
	resetWatchStoreForTests();
});

describe("watch pairing", () => {
	it("pairs once with this install's id and the Clerk session, then resends", async () => {
		const pair = pairAnswer();
		expect(await syncWatch({ ...base, pair })).toBe("paired");
		expect(pair).toHaveBeenCalledWith({
			installId: "11111111-2222-3333-4444-555555555555",
			sessionId: "sess_1",
		});
		expect(send).toHaveBeenLastCalledWith({
			deviceKey: KEY,
			siteUrl: "https://x.convex.site",
			units: "kg",
			defaultRestSeconds: 90,
			locale: "nl",
			modules: ["training", "today"],
			restTap: true,
		});
		expect(await syncWatch({ ...base, pair })).toBe("sent");
		expect(pair).toHaveBeenCalledTimes(1);
	});

	it("waits for a watch with Foundry on it before asking for a key", async () => {
		const pair = pairAnswer();
		expect(await syncWatch({ ...base, watch: NO_WATCH, pair })).toBe("skipped");
		expect(pair).not.toHaveBeenCalled();
		expect(send).not.toHaveBeenCalled();
	});

	it("pairs again for a new session or a key Convex no longer knows", async () => {
		await syncWatch({ ...base, pair: pairAnswer() });
		const again = pairAnswer(KEY2, "dev2");
		expect(await syncWatch({ ...base, sessionId: "sess_2", pair: again })).toBe(
			"paired",
		);
		expect((await readPairing())?.sessionId).toBe("sess_2");
		const third = pairAnswer(KEY, "dev3");
		// Just paired and not in `devices` yet: trusted.
		expect(
			await syncWatch({
				...base,
				sessionId: "sess_2",
				pair: third,
				knownDevices: [],
				now: base.now + 1_000,
			}),
		).toBe("sent");
		// Later and still missing: revoked elsewhere, so pair again.
		expect(
			await syncWatch({
				...base,
				sessionId: "sess_2",
				pair: third,
				knownDevices: ["dev1"],
				now: base.now + 120_000,
			}),
		).toBe("paired");
		expect((await readPairing())?.deviceId).toBe("dev3");
	});

	it("refuses an answer it could not hand the watch", async () => {
		const pair = jest.fn(async () => ({
			deviceId: "dev1",
			key: "fw_short",
			siteUrl: "https://x.convex.site",
		}));
		await expect(syncWatch({ ...base, pair })).rejects.toThrow();
		expect(await readPairing()).toBeNull();
		expect(send).not.toHaveBeenCalled();
	});

	it("unpairs the watch and forgets the key when nobody is signed in", async () => {
		await syncWatch({ ...base, pair: pairAnswer() });
		expect(await syncWatch({ ...base, userId: null, pair: pairAnswer() })).toBe(
			"unpaired",
		);
		expect(send).toHaveBeenLastCalledWith({ unpaired: true });
		expect(await readPairing()).toBeNull();
	});

	it("tells Convex before the watch on sign-out, and never hangs on it", async () => {
		await syncWatch({ ...base, pair: pairAnswer() });
		const forget = jest.fn(async () => null);
		await forgetWatchSession(forget, "sess_1");
		expect(forget).toHaveBeenCalledWith({ sessionId: "sess_1" });
		expect(forget.mock.invocationCallOrder[0]).toBeLessThan(
			send.mock.invocationCallOrder.at(-1) ?? 0,
		);
		expect(send).toHaveBeenLastCalledWith({ unpaired: true });
		expect(await readPairing()).toBeNull();

		jest.useFakeTimers();
		const hanging = forgetWatchSession(() => new Promise(() => {}), "sess_1");
		await jest.advanceTimersByTimeAsync(15_000);
		await hanging;
		jest.useRealTimers();
		expect(send).toHaveBeenLastCalledWith({ unpaired: true });
	});

	it("pairs nothing for a session that is signing out", async () => {
		await syncWatch({ ...base, pair: pairAnswer() });
		await forgetWatchSession(async () => null, "sess_1");
		const pair = pairAnswer(KEY2, "dev2");
		// Clerk still reports the session until signOut() ends.
		expect(await syncWatch({ ...base, pair, now: Date.now() })).toBe("skipped");
		expect(pair).not.toHaveBeenCalled();
		expect(await syncWatch({ ...base, userId: null, pair })).toBe("unpaired");
		expect(
			await syncWatch({ ...base, sessionId: "sess_2", pair, now: Date.now() }),
		).toBe("paired");
	});

	it("keeps the pairing when Ontkoppelen cannot reach Convex", async () => {
		await syncWatch({ ...base, pair: pairAnswer() });
		const sent = send.mock.calls.length;
		await expect(
			unpairWatch(async () => {
				throw new Error("offline");
			}),
		).rejects.toThrow();
		expect((await readPairing())?.deviceId).toBe("dev1");
		expect(send.mock.calls.length).toBe(sent);
		expect(await syncWatch({ ...base, pair: pairAnswer() })).toBe("sent");
	});

	it("lets a sign-out win over a pairing still waiting on Convex", async () => {
		let answer: (value: {
			deviceId: string;
			key: string;
			siteUrl: string;
		}) => void = () => {};
		const slow = jest.fn(
			() =>
				new Promise<{ deviceId: string; key: string; siteUrl: string }>(
					(resolve) => {
						answer = resolve;
					},
				),
		);
		const pairing = syncWatch({ ...base, pair: slow });
		const signOut = syncWatch({ ...base, userId: null, pair: slow });
		await new Promise((resolve) => setTimeout(resolve, 0));
		answer({ deviceId: "dev1", key: KEY, siteUrl: "https://x.convex.site" });
		await pairing;
		await signOut;
		expect(
			send.mock.calls.map(([context]) => context.unpaired ?? "paired"),
		).toEqual(["paired", true]);
		expect(await readPairing()).toBeNull();
	});

	it("Ontkoppelen revokes the key and stays unpaired until Opnieuw koppelen", async () => {
		await syncWatch({ ...base, pair: pairAnswer() });
		const revoke = jest.fn(async () => null);
		await unpairWatch(revoke);
		expect(revoke).toHaveBeenCalledWith({ deviceId: "dev1" });
		expect(send).toHaveBeenLastCalledWith({ unpaired: true });
		const pair = pairAnswer(KEY2, "dev2");
		expect(await syncWatch({ ...base, pair })).toBe("unpaired");
		expect(pair).not.toHaveBeenCalled();
		await changeWatchSettings({ unpaired: false });
		expect(await syncWatch({ ...base, pair })).toBe("paired");
	});

	it("carries the switches to the watch", async () => {
		await syncWatch({ ...base, pair: pairAnswer() });
		await changeWatchSettings({ modules: ["training"], restTap: false });
		await syncWatch({ ...base, pair: pairAnswer() });
		expect(send).toHaveBeenLastCalledWith(
			expect.objectContaining({ modules: ["training"], restTap: false }),
		);
		expect(JSON.parse(mockStore.get("foundry.watch.settings") ?? "{}")).toEqual(
			{
				modules: ["training"],
				restTap: false,
				unpaired: false,
			},
		);
		expect(SecureStore.setItemAsync).toHaveBeenCalled();
	});
});
