import { sharePng } from "./session-share";

const mockWrite = jest.fn();
const mockDelete = jest.fn();
const mockShare = jest.fn();
jest.mock("expo-crypto", () => ({ randomUUID: () => "temporary" }));
jest.mock("expo-file-system", () => ({
	Paths: { cache: "cache" },
	Directory: class {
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
