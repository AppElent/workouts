import { act, fireEvent, screen } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { Alert, Pressable, Text } from "react-native";
import { type Locale, LocaleProvider, useI18n } from "../i18n";
import { pressPending } from "../test-support/press-pending";
import { renderThemed } from "../test-support/render-themed";
import { ConfirmProvider, useConfirm } from "./confirm-dialog";

/** These primitives read their fallback labels from the message catalog. */
const render = async (ui: ReactElement) =>
	await renderThemed(ui, { wrapper: LocaleProvider });

function Prompt({
	answered,
	cancelLabel = "Keep set",
}: {
	answered: (value: boolean) => void;
	cancelLabel?: string | null;
}) {
	const confirm = useConfirm();
	return (
		<Pressable
			onPress={async () =>
				answered(
					await confirm({
						title: "Delete this set?",
						confirmLabel: "Delete set",
						cancelLabel: cancelLabel ?? undefined,
						destructive: true,
					}),
				)
			}
		>
			<Text>Ask</Text>
		</Pressable>
	);
}

function SwitchLocale({ to }: { to: Locale }) {
	const { setLocale } = useI18n();
	return <Pressable testID={`to-${to}`} onPress={() => setLocale(to)} />;
}

afterEach(() => jest.restoreAllMocks());

it("uses native cancel/destructive actions and waits for the user's answer", async () => {
	const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
	const answered = jest.fn();
	await render(
		<ConfirmProvider>
			<Prompt answered={answered} />
		</ConfirmProvider>,
	);
	const { settled: asking } = await pressPending(screen.getByText("Ask"));
	expect(answered).not.toHaveBeenCalled();
	const buttons = alert.mock.calls[0][2];
	if (!buttons) throw new Error("Native alert did not receive any actions");
	expect(buttons.map(({ text, style }) => ({ text, style }))).toEqual([
		{ text: "Keep set", style: "cancel" },
		{ text: "Delete set", style: "destructive" },
	]);
	await act(async () => buttons[0].onPress?.());
	await asking;
	expect(answered).toHaveBeenLastCalledWith(false);
	const { settled: askingAgain } = await pressPending(screen.getByText("Ask"));
	await act(async () => alert.mock.calls[1][2]?.[1].onPress?.());
	await askingAgain;
	expect(answered).toHaveBeenLastCalledWith(true);
});

it("does not let a dismissed alert answer a newer confirmation", async () => {
	const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
	const answered = jest.fn();
	await render(
		<ConfirmProvider>
			<Prompt answered={answered} />
		</ConfirmProvider>,
	);
	const { settled: asking } = await pressPending(screen.getByText("Ask"));
	const first = alert.mock.calls[0];
	await act(async () => first[2]?.[0].onPress?.());
	await asking;
	const { settled: askingAgain } = await pressPending(screen.getByText("Ask"));
	await act(async () => first[3]?.onDismiss?.());
	expect(answered).toHaveBeenCalledTimes(1);
	await act(async () => alert.mock.calls[1][2]?.[1].onPress?.());
	await askingAgain;
	expect(answered).toHaveBeenLastCalledWith(true);
});

it("settles pending callers when the signed-in shell unmounts", async () => {
	jest.spyOn(Alert, "alert").mockImplementation(() => {});
	const answered = jest.fn();
	const app = await render(
		<ConfirmProvider>
			<Prompt answered={answered} />
		</ConfirmProvider>,
	);
	const { settled: asking } = await pressPending(screen.getByText("Ask"));
	await app.unmount();
	await asking;
	expect(answered).toHaveBeenCalledWith(false);
});

it("labels the default cancel button in the app's language, also after a switch (APP-1451)", async () => {
	const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
	await render(
		<>
			<SwitchLocale to="nl" />
			<SwitchLocale to="en" />
			<ConfirmProvider>
				<Prompt answered={jest.fn()} cancelLabel={null} />
			</ConfirmProvider>
		</>,
	);
	const askAndCancel = async () => {
		const { settled } = await pressPending(screen.getByText("Ask"));
		const cancel = alert.mock.lastCall?.[2]?.[0];
		await act(async () => cancel?.onPress?.());
		await settled;
		return cancel?.text;
	};

	expect(await askAndCancel()).toBe("Keep");
	await fireEvent.press(screen.getByTestId("to-nl"));
	expect(await askAndCancel()).toBe("Behouden");
	await fireEvent.press(screen.getByTestId("to-en"));
	expect(await askAndCancel()).toBe("Keep");
});

it("keeps a caller's own cancel label in Dutch", async () => {
	const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
	await render(
		<>
			<SwitchLocale to="nl" />
			<ConfirmProvider>
				<Prompt answered={jest.fn()} cancelLabel="Set houden" />
			</ConfirmProvider>
		</>,
	);
	await fireEvent.press(screen.getByTestId("to-nl"));
	const { settled } = await pressPending(screen.getByText("Ask"));
	const cancel = alert.mock.lastCall?.[2]?.[0];
	expect(cancel?.text).toBe("Set houden");
	await act(async () => cancel?.onPress?.());
	await settled;
});
