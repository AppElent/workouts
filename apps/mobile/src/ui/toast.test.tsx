import { act, fireEvent, screen } from "@testing-library/react-native";
import { useEffect } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { renderThemed as render } from "../test-support/render-themed";
import { TOAST_MAX_SCALE, ToastProvider, useToast } from "./toast";

function Trigger({ onUndo }: { onUndo: () => void }) {
	const toast = useToast();
	useEffect(() => {
		toast.success("Appel toegevoegd aan Lunch", {
			action: { label: "Ongedaan maken", onPress: onUndo },
		});
	}, [onUndo, toast]);
	return null;
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe("a toast with an action", () => {
	it("offers the action and dismisses itself once it is used", async () => {
		const undo = jest.fn();
		await render(
			<SafeAreaProvider
				initialMetrics={{
					frame: { x: 0, y: 0, width: 390, height: 844 },
					insets: { top: 47, left: 0, right: 0, bottom: 34 },
				}}
			>
				<ToastProvider>
					<Trigger onUndo={undo} />
				</ToastProvider>
			</SafeAreaProvider>,
		);
		expect(screen.getByText("Appel toegevoegd aan Lunch")).toBeTruthy();
		await act(() => jest.advanceTimersByTime(700));
		await fireEvent.press(
			screen.getByRole("button", { name: "Ongedaan maken" }),
		);
		expect(undo).toHaveBeenCalledTimes(1);
		expect(screen.queryByText("Appel toegevoegd aan Lunch")).toBeNull();
	});

	it("ignores a tap that lands as it appears, aimed at the row beneath", async () => {
		const undo = jest.fn();
		await render(
			<SafeAreaProvider
				initialMetrics={{
					frame: { x: 0, y: 0, width: 390, height: 844 },
					insets: { top: 47, left: 0, right: 0, bottom: 34 },
				}}
			>
				<ToastProvider>
					<Trigger onUndo={undo} />
				</ToastProvider>
			</SafeAreaProvider>,
		);
		await act(() => jest.advanceTimersByTime(300));
		await fireEvent.press(
			screen.getByRole("button", { name: "Ongedaan maken" }),
		);
		expect(undo).not.toHaveBeenCalled();
		expect(screen.getByText("Appel toegevoegd aan Lunch")).toBeTruthy();
	});

	it("stays long enough to reach the action", async () => {
		await render(
			<SafeAreaProvider
				initialMetrics={{
					frame: { x: 0, y: 0, width: 390, height: 844 },
					insets: { top: 47, left: 0, right: 0, bottom: 34 },
				}}
			>
				<ToastProvider>
					<Trigger onUndo={() => {}} />
				</ToastProvider>
			</SafeAreaProvider>,
		);
		await act(() => jest.advanceTimersByTime(4500));
		expect(screen.getByText("Appel toegevoegd aan Lunch")).toBeTruthy();
		await act(() => jest.advanceTimersByTime(2000));
		expect(screen.queryByText("Appel toegevoegd aan Lunch")).toBeNull();
	});
});

function PlainTrigger() {
	const toast = useToast();
	useEffect(() => {
		toast.success("Weegmoment opgeslagen");
	}, [toast]);
	return null;
}

describe("a plain toast", () => {
	it("caps its text size so a long word wraps whole at the largest sizes (APP-2363)", async () => {
		await render(
			<SafeAreaProvider
				initialMetrics={{
					frame: { x: 0, y: 0, width: 375, height: 667 },
					insets: { top: 20, left: 0, right: 0, bottom: 0 },
				}}
			>
				<ToastProvider>
					<PlainTrigger />
				</ToastProvider>
			</SafeAreaProvider>,
		);
		expect(screen.getByText("Weegmoment opgeslagen").props).toMatchObject({
			maxFontSizeMultiplier: TOAST_MAX_SCALE,
		});
	});
});
