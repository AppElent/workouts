/**
 * The watch's string catalog: the Swift tests do not load it, so a counted noun
 * without a singular ("1 exercises", APP-1452) only shows on the watch.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

type Unit = { stringUnit: { value: string } };
type Varied = { variations?: { plural?: { one?: Unit; other?: Unit } } };
type Localization = Partial<Unit> &
	Varied & {
		substitutions?: Record<string, Varied & { argNum?: number }>;
	};
const catalog: {
	strings: Record<string, { localizations: Record<string, Localization> }>;
} = JSON.parse(
	readFileSync(
		path.resolve(__dirname, "../../../targets/watch/Localizable.xcstrings"),
		"utf8",
	),
);

/** The text for a count of one or more, with its substitutions filled in. */
function text(
	key: string,
	locale: string,
	form: "one" | "other",
): string | undefined {
	const entry = catalog.strings[key]?.localizations[locale];
	if (entry?.variations)
		return entry.variations.plural?.[form]?.stringUnit.value;
	return entry?.stringUnit?.value.replace(
		/%#@(\w+)@/g,
		(token, name: string) => {
			const part = entry.substitutions?.[name];
			return (
				part?.variations?.plural?.[form]?.stringUnit.value.replace(
					"%arg",
					`%${part.argNum}$lld`,
				) ?? token
			);
		},
	);
}

describe("watch strings", () => {
	const counted = Object.keys(catalog.strings).filter((key) =>
		/%lld [a-z ]*s\b/.test(key),
	);

	it.each(
		counted.flatMap((key) => ["en", "nl"].map((locale) => [key, locale])),
	)("%j has a singular and a plural in %s", (key, locale) => {
		const one = text(key, locale, "one");
		const other = text(key, locale, "other");
		expect(one).toBeTruthy();
		expect(other).toBeTruthy();
		expect(one).not.toBe(other);
	});

	it("counts the next routine's exercises and breaks only after the dot", () => {
		const key = "%@ · %lld exercises";
		const start = "%1$@ · %2$lld ";
		expect(text(key, "en", "one")).toBe(`${start}exercise`);
		expect(text(key, "en", "other")).toBe(`${start}exercises`);
		expect(text(key, "nl", "one")).toBe(`${start}oefening`);
		expect(text(key, "nl", "other")).toBe(`${start}oefeningen`);
	});

	it("counts the sets of a session finished on the iPhone", () => {
		const key = "On your iPhone. %lld sets · %lld min.";
		expect(text(key, "en", "one")).toBe(
			"On your iPhone. %1$lld set · %2$lld min.",
		);
		expect(text(key, "en", "other")).toBe(
			"On your iPhone. %1$lld sets · %2$lld min.",
		);
		expect(text(key, "nl", "one")).toBe(
			"Op je iPhone. %1$lld set · %2$lld min.",
		);
		expect(text(key, "nl", "other")).toBe(
			"Op je iPhone. %1$lld sets · %2$lld min.",
		);
	});
});
