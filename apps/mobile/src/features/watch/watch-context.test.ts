import {
	convexSiteUrl,
	deviceKeyFrom,
	isDeviceKey,
	watchContext,
	watchUnpairedContext,
} from "./watch-context";

describe("watch context", () => {
	it("makes a key in the approved shape from 32 bytes", () => {
		const key = deviceKeyFrom(Uint8Array.from({ length: 32 }, (_, i) => i * 7));
		expect(key).toMatch(/^fw_[0-9a-f]{64}$/);
		expect(key.startsWith("fw_00070e15")).toBe(true);
		expect(isDeviceKey(key)).toBe(true);
	});

	it("refuses anything but 32 bytes", () => {
		expect(() => deviceKeyFrom(new Uint8Array(16))).toThrow();
	});

	it("tells keys from other strings", () => {
		expect(isDeviceKey(null)).toBe(false);
		expect(isDeviceKey(`gw_${"a".repeat(64)}`)).toBe(false);
		expect(isDeviceKey(`fw_${"A".repeat(64)}`)).toBe(false);
	});

	it("points the watch at the deployment's HTTP Actions origin", () => {
		expect(convexSiteUrl("https://fine-akita-444.eu-west-1.convex.cloud")).toBe(
			"https://fine-akita-444.eu-west-1.convex.site",
		);
		expect(convexSiteUrl("http://127.0.0.1:3210")).toBeNull();
		expect(convexSiteUrl("https://example.com")).toBeNull();
		expect(convexSiteUrl("not a url")).toBeNull();
		expect(convexSiteUrl(undefined)).toBeNull();
	});

	it("carries exactly the designed keys", () => {
		const context = watchContext({
			deviceKey: `fw_${"0".repeat(64)}`,
			siteUrl: "https://x.convex.site",
			units: "kg",
			defaultRestSeconds: 90,
			locale: "nl",
		});
		expect(Object.keys(context).sort()).toEqual([
			"defaultRestSeconds",
			"deviceKey",
			"locale",
			"siteUrl",
			"units",
		]);
	});

	it("refuses to send a malformed key", () => {
		expect(() =>
			watchContext({
				deviceKey: "fw_short",
				siteUrl: "https://x.convex.site",
				units: "kg",
				defaultRestSeconds: 90,
				locale: "en",
			}),
		).toThrow();
	});

	it("ends a pairing with the unpaired context", () => {
		expect(watchUnpairedContext()).toEqual({ unpaired: true });
	});
});
