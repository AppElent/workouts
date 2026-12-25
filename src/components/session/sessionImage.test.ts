import { sessionImage } from "@foundry/core";
import { expect, it } from "vitest";
import { session } from "#/lib/i18n/messages/en/session";

const saved = {
	status: "completed",
	startTime: 1000,
	endTime: 60_999,
	name: "PRIVATE",
	plannedSets: [{ setType: "working" }],
};
const work = {
	setType: "working",
	performanceVerified: true,
	notes: "PRIVATE",
};
const copy = session.summary.image;

it.each([
	{ status: "active" },
	{ status: "cancelled" },
	{ endTime: undefined },
	{ endTime: 999 },
	{ endTime: NaN },
])("withholds the image for %o", (changes) => {
	expect(sessionImage({ ...saved, ...changes }, [work], "en", copy)).toBeNull();
});

it("counts verified drop and failure sets, never plan rows or legacy targets", () => {
	const excluded = [
		{ ...work, setType: "warmup" },
		{ ...work, performanceVerified: false },
		{ setType: "working" },
	];
	expect(sessionImage(saved, excluded, "en", copy)).toBeNull();
	expect(
		sessionImage(
			saved,
			[
				...excluded,
				{ ...work, setType: "drop" },
				{ ...work, setType: "failure" },
			],
			"en",
			copy,
		),
	).toEqual({
		heading: "Strength session",
		minutes: "0 min",
		sets: "2 working sets",
	});
});
