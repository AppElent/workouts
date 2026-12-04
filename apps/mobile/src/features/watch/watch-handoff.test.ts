import { renderHook, waitFor } from "@testing-library/react-native";
import * as SecureStore from "expo-secure-store";
import { updateWatchContext } from "../../../modules/watch-connectivity";
import {
	handsOffStubKey,
	stubDeviceKey,
	useWatchHandoff,
} from "./watch-handoff";

jest.mock("../../../modules/watch-connectivity", () => ({
	updateWatchContext: jest.fn(async () => "sent"),
}));
jest.mock("expo-crypto", () => ({
	getRandomBytes: jest.fn(() => new Uint8Array(32).fill(171)),
}));
jest.mock("expo-secure-store", () => {
	const store = new Map<string, string>();
	return {
		getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
		setItemAsync: jest.fn(async (key: string, value: string) => {
			store.set(key, value);
		}),
		deleteItemAsync: jest.fn(async (key: string) => {
			store.delete(key);
		}),
	};
});
jest.mock("expo-constants", () => ({
	__esModule: true,
	default: { expoConfig: { extra: { appVariant: "development" } } },
}));

const send = jest.mocked(updateWatchContext);
const KEY = `fw_${"ab".repeat(32)}`;

beforeEach(() => send.mockClear());

describe("watch handoff", () => {
	it("makes the stub key once and keeps it", async () => {
		expect(await stubDeviceKey()).toBe(KEY);
		expect(await stubDeviceKey()).toBe(KEY);
		expect(SecureStore.setItemAsync).toHaveBeenCalledTimes(1);
	});

	it("hands off only from Development and Preview builds", () => {
		expect(handsOffStubKey("development")).toBe(true);
		expect(handsOffStubKey("preview")).toBe(true);
		expect(handsOffStubKey("production")).toBe(false);
		expect(handsOffStubKey("unknown")).toBe(false);
	});

	it("sends the pairing once someone is signed in", async () => {
		renderHook(() => useWatchHandoff(true, "user_1", "nl"));
		await waitFor(() => expect(send).toHaveBeenCalled());
		expect(send).toHaveBeenCalledWith({
			deviceKey: KEY,
			siteUrl: "https://example.convex.site",
			units: "kg",
			defaultRestSeconds: 90,
			locale: "nl",
		});
	});

	it("unpairs the watch and forgets the key when nobody is signed in", async () => {
		await stubDeviceKey();
		renderHook(() => useWatchHandoff(true, null, "en"));
		await waitFor(() => expect(send).toHaveBeenCalledWith({ unpaired: true }));
		await waitFor(() =>
			expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith(
				"foundry.watch.stubDeviceKey",
			),
		);
		expect(
			await SecureStore.getItemAsync("foundry.watch.stubDeviceKey"),
		).toBeNull();
		// Forgotten before the watch hears of it, so a quick sign-in cannot reuse it.
		expect(
			jest.mocked(SecureStore.deleteItemAsync).mock.invocationCallOrder[0],
		).toBeLessThan(send.mock.invocationCallOrder[0]);
	});

	it("lets a sign-out win over a pairing still reading SecureStore", async () => {
		let release: () => void = () => {};
		const read = jest.mocked(SecureStore.getItemAsync);
		read.mockImplementationOnce(
			(key: string) =>
				new Promise<string | null>((resolve) => {
					release = () =>
						resolve(key === "foundry.watch.stubDeviceKey" ? KEY : null);
				}),
		);
		const { rerender } = await renderHook(
			({ userId }: { userId: string | null }) =>
				useWatchHandoff(true, userId, "en"),
			{ initialProps: { userId: "user_1" as string | null } },
		);
		await rerender({ userId: null });
		release();
		await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
		expect(
			send.mock.calls.map(([context]) => context.unpaired ?? "paired"),
		).toEqual(["paired", true]);
	});

	it("waits for Clerk before saying anything", () => {
		renderHook(() => useWatchHandoff(false, null, "en"));
		expect(send).not.toHaveBeenCalled();
	});
});
