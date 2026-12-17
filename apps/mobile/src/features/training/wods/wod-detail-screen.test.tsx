import { useMutation, useQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import { router } from "expo-router";
import { act, fireEvent, screen } from "expo-router/testing-library";
import { Pressable } from "react-native";
import * as WodRoute from "../../../../app/(app)/wod/[id]";
import * as WodsRoute from "../../../../app/(app)/wods";
import { useI18n } from "../../../i18n";
import { renderApp } from "../../../test-support/render-app";
import { opacity } from "../../../theme";

const wod = {
	_id: "wod-1",
	_creationTime: 1,
	name: "Cindy",
	type: "amrap",
	isDefault: true,
	durationSeconds: 1200,
	movements: [{ name: "Pull-ups", reps: 5 }],
};
const best = {
	_id: "result-1",
	_creationTime: 1,
	wodId: "wod-1",
	date: Date.UTC(2026, 0, 1, 12),
	rxScaled: "rx",
	rounds: 4,
	reps: 8,
};
const log = jest.fn();

beforeEach(() => {
	log.mockReset().mockResolvedValue("result-2");
	jest.mocked(useQuery).mockImplementation(((ref: never, args: unknown) => {
		if (args === "skip") return undefined;
		const name = getFunctionName(ref);
		if (name === "wods:getById") return wod;
		if (name === "wodResults:getBest") return best;
		return [];
	}) as never);
	jest.mocked(useMutation).mockImplementation(() => log as never);
});

function WodsWithLanguage() {
	const { setLocale } = useI18n();
	return (
		<>
			<WodsRoute.default />
			<Pressable testID="to-dutch" onPress={() => setLocale("nl")} />
		</>
	);
}

// APP-1536: the button kept its full colour while a tap did nothing.
it("dims Log result until the score is complete", async () => {
	await renderApp("/wod/wod-1", { "wod/[id]": WodRoute });
	const submit = () => screen.getByRole("button", { name: "Log result" });
	await screen.findByPlaceholderText("Rounds");

	expect(submit()).toBeDisabled();
	expect(submit()).toHaveStyle({ opacity: opacity.disabled });
	await fireEvent.press(submit());
	expect(log).not.toHaveBeenCalled();

	await fireEvent.changeText(screen.getByPlaceholderText("Rounds"), "5");
	await fireEvent.changeText(screen.getByPlaceholderText("+ reps"), "12");

	expect(submit()).toBeEnabled();
	expect(submit()).not.toHaveStyle({ opacity: opacity.disabled });
	await fireEvent.press(submit());
	expect(log).toHaveBeenCalledWith(
		expect.objectContaining({ rounds: 5, reps: 12 }),
	);
});

// APP-1552: the toast was English in Dutch and could read "+99996 reps".
it.each([
	["en", "5", "12", "New PR — +1 round 4 reps"],
	["en", "5", "4", "New PR — +1 round"],
	["nl", "5", "12", "Nieuw PR — +1 ronde 4 herh."],
	["nl", "5", "4", "Nieuw PR — +1 ronde"],
])(
	"names a new AMRAP PR in %s: %s + %s",
	async (locale, rounds, reps, text) => {
		await renderApp("/wods", {
			wods: { default: WodsWithLanguage },
			"wod/[id]": WodRoute,
		});
		if (locale === "nl") await fireEvent.press(screen.getByTestId("to-dutch"));
		await act(async () => router.push("/wod/wod-1"));
		const [roundsHint, repsHint, submit] =
			locale === "nl"
				? ["Rondes", "+ herhalingen", "Resultaat vastleggen"]
				: ["Rounds", "+ reps", "Log result"];
		await fireEvent.changeText(
			await screen.findByPlaceholderText(roundsHint),
			rounds,
		);
		await fireEvent.changeText(screen.getByPlaceholderText(repsHint), reps);
		await fireEvent.press(screen.getByRole("button", { name: submit }));
		expect(await screen.findByText(text)).toBeTruthy();
		expect(log).toHaveBeenCalledWith(
			expect.objectContaining({ rounds: Number(rounds), reps: Number(reps) }),
		);
	},
);
