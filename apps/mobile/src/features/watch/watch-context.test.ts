import {
	convexSiteUrl,
	isDeviceKey,
	watchContext,
	watchUnpairedContext,
} from "./watch-context";

describe("watch context", () => {
	it("tells keys from other strings", () => {
		expect(isDeviceKey(`fw_${"ab".repeat(32)}`)).toBe(true);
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
			modules: ["training", "today"],
			restTap: true,
		});
		expect(Object.keys(context).sort()).toEqual([
			"defaultRestSeconds",
			"deviceKey",
			"locale",
			"modules",
			"restTap",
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
				modules: ["training"],
				restTap: true,
			}),
		).toThrow();
	});

	it("ends a pairing with the unpaired context", () => {
		expect(watchUnpairedContext()).toEqual({ unpaired: true });
	});
});
