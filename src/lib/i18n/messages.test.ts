import {
	formatDuration,
	isAppErrorCode,
	messageParityMismatches,
} from "@foundry/core";
import { expect, it } from "vitest";
import { MESSAGES } from ".";

it("says the same things in every language, with the same placeholders", () => {
	expect(messageParityMismatches(MESSAGES)).toEqual([]);
});

it("words only server error codes, in every language", () => {
	for (const messages of Object.values(MESSAGES))
		expect(
			Object.keys(messages.errors).filter((code) => !isAppErrorCode(code)),
		).toEqual([]);
});

it("calls the web Profile page the same in the nav and the header menu", () => {
	for (const messages of Object.values(MESSAGES))
		expect(messages.auth.header.account).toBe(messages.nav.profile.label);
});

it("labels RX and Scaled results in every language", () => {
	expect(MESSAGES.en.wods.rxScaled).toEqual({ rx: "RX", scaled: "Scaled" });
	expect(MESSAGES.nl.wods.rxScaled).toEqual({ rx: "RX", scaled: "Scaled" });
});

it("writes duration units in the reader's language", () => {
	expect(formatDuration(72 * 60, MESSAGES.en.common.duration)).toBe(
		"1 h 12 min",
	);
	expect(formatDuration(72 * 60, MESSAGES.nl.common.duration)).toBe(
		"1 u 12 min",
	);
});
