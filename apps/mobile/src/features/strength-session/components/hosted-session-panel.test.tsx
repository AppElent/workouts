import { fireEvent, screen } from "@testing-library/react-native";
import { useMutation, useQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import { SafeAreaProvider } from "react-native-safe-area-context";
import type { Id } from "../../../convex/api";
import { LocaleProvider } from "../../../i18n";
import { renderThemed } from "../../../test-support/render-themed";
import { opacity } from "../../../theme";
import { ToastProvider } from "../../../ui/toast";
import { HostedSessionPanel } from "./hosted-session-panel";

const hosted = {
	title: "Friday class",
	template: {
		strengthBlocks: [],
		wodBlocks: [
			{
				blockId: "wod-a",
				name: "Cindy",
				type: "amrap",
				levels: [{ level: "rx" }],
			},
		],
	},
};
const submit = jest.fn();
const sessionId = "session-1" as Id<"workoutSessions">;

beforeEach(() => {
	submit.mockReset().mockResolvedValue(null);
	jest.mocked(useQuery).mockImplementation(((ref: never, args: unknown) => {
		if (args === "skip") return undefined;
		if (getFunctionName(ref) === "hostedWorkoutParticipants:getBySession")
			return { hosted };
		return undefined;
	}) as never);
	jest.mocked(useMutation).mockImplementation(() => submit as never);
});

async function renderPanel({ busy = false, writable = true } = {}) {
	await renderThemed(
		<SafeAreaProvider
			initialMetrics={{
				frame: { x: 0, y: 0, width: 390, height: 844 },
				insets: { top: 47, left: 0, right: 0, bottom: 34 },
			}}
		>
			<LocaleProvider>
				<ToastProvider>
					<HostedSessionPanel
						sessionId={sessionId}
						busy={busy}
						writable={writable}
						write={async (action) => {
							await action();
							return true;
						}}
					/>
				</ToastProvider>
			</LocaleProvider>
		</SafeAreaProvider>,
	);
}

const button = () => screen.getByRole("button", { name: "Submit score" });

async function enterScore() {
	await fireEvent.changeText(screen.getByPlaceholderText("Rounds"), "5");
	await fireEvent.changeText(screen.getByPlaceholderText("+ reps"), "12");
}

function expectDisabled() {
	expect(button()).toBeDisabled();
	expect(button()).toHaveStyle({ opacity: opacity.disabled });
}

// APP-1792: the button kept its full colour while a tap did nothing.
it("dims Submit score until the score is complete", async () => {
	await renderPanel();

	expectDisabled();
	await fireEvent.press(button());
	expect(submit).not.toHaveBeenCalled();

	await enterScore();

	expect(button()).toBeEnabled();
	expect(button()).not.toHaveStyle({ opacity: opacity.disabled });
	await fireEvent.press(button());
	expect(submit).toHaveBeenCalledWith(
		expect.objectContaining({
			sessionId,
			wodBlockId: "wod-a",
			level: "rx",
			rounds: 5,
			reps: 12,
		}),
	);
});

it("dims Submit score when the session cannot be written to", async () => {
	await renderPanel({ writable: false });
	await enterScore();

	expectDisabled();
	await fireEvent.press(button());
	expect(submit).not.toHaveBeenCalled();
});

it("dims the button while a submit is in flight", async () => {
	await renderPanel({ busy: true });
	await enterScore();

	const submitting = screen.getByRole("button", { name: "Submitting…" });
	expect(submitting).toBeDisabled();
	expect(submitting).toHaveStyle({ opacity: opacity.disabled });
});
