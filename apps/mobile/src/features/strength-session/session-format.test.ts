import { commonEn, commonNl } from "../../i18n/messages/common";
import {
	formatDurationGap,
	formatLoadOnly,
	formatRest,
	formatSetFull,
	formatSetShort,
	formatSuggestionChange,
	LOADED_FORMAT,
} from "./session-format";

const HOLD = { bodyweight: true, timed: true };
const BODYWEIGHT = { bodyweight: true, timed: false };

describe("set formats", () => {
	it("reads a hold in seconds", () => {
		expect(formatSetShort({ kg: 0, unit: "kg", reps: 45 }, HOLD, "en")).toBe(
			"45 s",
		);
		expect(formatSetShort({ kg: 10, unit: "kg", reps: 45 }, HOLD, "en")).toBe(
			"+10 × 45 s",
		);
		expect(formatSetFull({ kg: 0, unit: "kg", reps: 60 }, HOLD, "nl")).toBe(
			"60 s",
		);
	});
	it("names pounds on a hold once logged in lbs", () => {
		const row = { kg: 19.958, unit: "lbs", typedLbs: 44, reps: 45 } as const;
		expect(formatSetShort(row, HOLD, "en")).toBe("+44 lbs × 45 s");
		expect(formatLoadOnly(row, HOLD, "en")).toBe("+44 lbs");
	});
	it("keeps reps for other exercises", () => {
		expect(
			formatSetShort({ kg: 0, unit: "kg", reps: 12 }, BODYWEIGHT, "en"),
		).toBe("+0 × 12");
		expect(
			formatSetFull({ kg: 95, unit: "kg", reps: 5 }, LOADED_FORMAT, "en"),
		).toBe("95 kg × 5");
	});
});

describe("suggestion change", () => {
	it("signs the load in the locale, then the count", () => {
		expect(
			formatSuggestionChange({ load: 2.5, count: 0 }, LOADED_FORMAT, "nl"),
		).toBe("+2,5");
		expect(
			formatSuggestionChange({ load: -5, count: 0 }, LOADED_FORMAT, "en"),
		).toBe("−5");
		expect(
			formatSuggestionChange({ load: 0, count: 1 }, BODYWEIGHT, "en"),
		).toBe("+1");
		expect(formatSuggestionChange({ load: 0, count: 5 }, HOLD, "nl")).toBe(
			"+5 s",
		);
	});
});

describe.each([
	{ locale: "en", units: commonEn.duration, hour: "h" },
	{ locale: "nl", units: commonNl.duration, hour: "u" },
])("rest and duration gaps in $locale", ({ units, hour }) => {
	it("writes a rest with units, never as a clock", () => {
		expect(formatRest(90, units)).toBe("1 min 30 s");
		expect(formatRest(120, units)).toBe("2 min");
		expect(formatRest(45, units)).toBe("45 s");
		expect(formatRest(0, units)).toBe("0 s");
	});
	it("rounds a gap of a minute or more to whole minutes", () => {
		expect(formatDurationGap(40, units)).toBe("40 s");
		expect(formatDurationGap(59, units)).toBe("59 s");
		expect(formatDurationGap(60, units)).toBe("1 min");
		expect(formatDurationGap(130, units)).toBe("2 min");
		expect(formatDurationGap(-150, units)).toBe("3 min");
		expect(formatDurationGap(3720, units)).toBe(`1 ${hour} 2 min`);
	});
});
