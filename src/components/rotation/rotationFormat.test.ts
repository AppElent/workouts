import { expect, it } from "vitest";
import { en } from "#/lib/i18n/messages/en";
import { formatTopSet, type TopSet } from "./rotationFormat";

const set = (over: Partial<TopSet>): TopSet => ({
	exerciseName: "Squat",
	weight: 100,
	unit: "kg",
	reps: 5,
	timed: false,
	bodyweight: false,
	suggested: false,
	...over,
});

it("formats loads, added load, reps alone and holds", () => {
	const copy = en.rotation;
	expect(formatTopSet(set({ weight: 62.5, reps: 8 }), "en", copy)).toBe(
		"62.5 kg × 8",
	);
	expect(
		formatTopSet(set({ weight: 10, reps: 12, bodyweight: true }), "en", copy),
	).toBe("+10 kg × 12");
	expect(
		formatTopSet(set({ weight: 0, reps: 12, bodyweight: true }), "en", copy),
	).toBe("12 reps");
	expect(formatTopSet(set({ weight: 0, reps: 1 }), "en", copy)).toBe("1 rep");
	expect(
		formatTopSet(set({ weight: 0, reps: 45, timed: true }), "en", copy),
	).toBe("45 s");
	expect(
		formatTopSet(
			set({ weight: 10, reps: 45, timed: true, bodyweight: true }),
			"en",
			copy,
		),
	).toBe("+10 kg × 45 s");
	expect(formatTopSet(set({ weight: 135, unit: "lbs" }), "en", copy)).toBe(
		"135 lbs × 5",
	);
});
