import { expect, it } from "vitest";
import { formatShortDate, formatWeekLabel } from "./format";

const at = new Date(2026, 10, 26, 12).getTime();

it("writes a short date in the reader's language", () => {
	expect(formatShortDate("en", at)).toBe("Nov 26");
	expect(formatShortDate("nl", at)).toBe("26 nov");
});

it("labels an ISO week by its Monday in the reader's language", () => {
	expect(formatWeekLabel("en", "2026-W49")).toBe("Nov 30");
	expect(formatWeekLabel("nl", "2026-W49")).toBe("30 nov");
	expect(formatWeekLabel("en", "2026-W01")).toBe("Dec 29");
	expect(formatWeekLabel("nl", "2026-W01")).toBe("29 dec");
});

it("keeps a malformed week key as it is", () => {
	expect(formatWeekLabel("en", "week 49")).toBe("week 49");
});
