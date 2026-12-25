import { Platform } from "react-native";
import { cleanPreviousSessionImages, sharePng } from "./session-share-file";

const mockWrite = jest.fn();
const mockDelete = jest.fn();
const mockShare = jest.fn();
jest.mock("expo-crypto", () => ({ randomUUID: () => "temporary" }));
jest.mock("expo-file-system", () => ({
	Paths: { cache: "cache" },
	Directory: class Directory {
		exists = true;
		list() {
			return [new Directory()];
		}
		create = jest.fn();
		delete = mockDelete;
	},
	File: class {
		uri = "cache/session.png";
		create = jest.fn();
		write = mockWrite;
	},
}));
jest.mock("expo-sharing", () => ({
	shareAsync: (...args: unknown[]) => mockShare(...args),
}));

it.each([false, true])(
	"removes the preview file after the sheet returns (failure %s)",
	async (fail) => {
		jest.clearAllMocks();
		mockShare.mockImplementationOnce(async () => {
			expect(mockDelete).not.toHaveBeenCalled();
			if (fail) throw new Error("unavailable");
		});
		const result = sharePng("QUJD");
		if (fail) await expect(result).rejects.toThrow("unavailable");
		else await result;
		expect(mockWrite).toHaveBeenCalledWith("QUJD", { encoding: "base64" });
		expect(mockShare).toHaveBeenCalledWith("cache/session.png", {
			mimeType: "image/png",
			UTI: "public.png",
		});
		expect(mockDelete).toHaveBeenCalledTimes(1);
	},
);

describe("Android chooser lifetime", () => {
	const original = Platform.OS;
	beforeEach(() => {
		jest.clearAllMocks();
		jest.useFakeTimers();
		Platform.OS = "android";
	});
	afterEach(() => {
		Platform.OS = original;
		jest.useRealTimers();
	});
	it("keeps a URI readable after chooser completion and then removes it", async () => {
		await sharePng("QUJD");
		jest.advanceTimersByTime(299999);
		expect(mockDelete).not.toHaveBeenCalled();
		jest.advanceTimersByTime(1);
		expect(mockDelete).toHaveBeenCalledTimes(1);
	});
	it("removes failed exports immediately", async () => {
		mockShare.mockRejectedValueOnce(new Error("unavailable"));
		await expect(sharePng("QUJD")).rejects.toThrow("unavailable");
		expect(mockDelete).toHaveBeenCalledTimes(1);
	});
	it("cleans previous process exports without deleting a pending read at startup", () => {
		cleanPreviousSessionImages();
		expect(mockDelete).not.toHaveBeenCalled();
		jest.advanceTimersByTime(300000);
		expect(mockDelete).toHaveBeenCalledTimes(1);
	});
});
