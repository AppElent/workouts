import { act, fireEvent, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { Platform } from "react-native";
import RotationEditorRoute from "../../../../app/(app)/rotation-editor";
import { renderScreen } from "../../../test-support/render-screen";

type Guard = (event: { data: { action: { type: string } } }) => void;
const mockGuard: { prevent: boolean; callback: Guard } = {
	prevent: false,
	callback: () => {},
};
const mockBack = jest.fn();
const mockDispatch = jest.fn();
const mockConfirm = jest.fn();
type ScreenProps = {
	onClose: () => void;
	onBusyChange: (busy: boolean) => void;
	onDirtyChange: (dirty: boolean) => void;
};
const mockScreen: { props?: ScreenProps } = {};

jest.mock("expo-router", () => {
	const Stack = Object.assign(() => null, {
		Screen: () => null,
		Toolbar: Object.assign(
			({ children }: { children: ReactNode }) => children,
			{
				Button: ({
					onPress,
					children,
				}: {
					onPress: () => void;
					children: ReactNode;
				}) => {
					const { Text } = jest.requireActual("react-native");
					return (
						<Text accessibilityRole="button" onPress={onPress}>
							{children}
						</Text>
					);
				},
			},
		),
	});
	return {
		...jest.requireActual("expo-router"),
		Stack,
		useRouter: () => ({ back: mockBack }),
		useNavigation: () => ({ dispatch: mockDispatch }),
		usePreventRemove: (prevent: boolean, callback: Guard) => {
			mockGuard.prevent = prevent;
			mockGuard.callback = callback;
		},
	};
});
jest.mock("../../../ui/confirm-dialog", () => ({
	...jest.requireActual("../../../ui/confirm-dialog"),
	useConfirm: () => mockConfirm,
}));
jest.mock("./rotation-editor-screen", () => ({
	RotationEditorScreen: (props: ScreenProps) => {
		mockScreen.props = props;
		return null;
	},
}));
const back = { type: "GO_BACK" };
const props = () => mockScreen.props as ScreenProps;
/** A swipe or hardware Back: the router asks the guard when it is on. */
async function dismiss() {
	if (!mockGuard.prevent) return mockDispatch(back);
	await act(async () => mockGuard.callback({ data: { action: back } }));
}

beforeEach(() => {
	Platform.OS = "ios";
	mockBack.mockReset();
	mockDispatch.mockReset();
	mockConfirm.mockReset();
});

it("closes a clean editor without asking", async () => {
	await renderScreen(<RotationEditorRoute />);
	await dismiss();
	expect(mockConfirm).not.toHaveBeenCalled();
	expect(mockDispatch).toHaveBeenCalledWith(back);
});

it("keeps edits when the person keeps editing", async () => {
	mockConfirm.mockResolvedValue(false);
	await renderScreen(<RotationEditorRoute />);
	await act(async () => props().onDirtyChange(true));
	await dismiss();
	expect(mockConfirm).toHaveBeenCalledTimes(1);
	expect(mockDispatch).not.toHaveBeenCalled();
	expect(mockGuard.prevent).toBe(true);
});

it("replays the dismissal once, after lifting the guard, when edits are discarded", async () => {
	mockConfirm.mockResolvedValue(true);
	await renderScreen(<RotationEditorRoute />);
	await act(async () => props().onDirtyChange(true));
	await dismiss();
	expect(mockGuard.prevent).toBe(false);
	expect(mockDispatch).toHaveBeenCalledTimes(1);
	expect(mockDispatch).toHaveBeenCalledWith(back);
	expect(mockConfirm).toHaveBeenCalledTimes(1);
});

it("asks on Cancel only with edits", async () => {
	mockConfirm.mockResolvedValue(true);
	await renderScreen(<RotationEditorRoute />);
	await act(async () => props().onDirtyChange(true));
	await fireEvent.press(screen.getByRole("button", { name: "Cancel" }));
	expect(mockConfirm).toHaveBeenCalledTimes(1);
	expect(mockBack).toHaveBeenCalledTimes(1);
});

it("holds the editor while saving and closes after a save without asking", async () => {
	await renderScreen(<RotationEditorRoute />);
	await act(async () => {
		props().onDirtyChange(true);
		props().onBusyChange(true);
	});
	await dismiss();
	expect(mockConfirm).not.toHaveBeenCalled();
	expect(mockDispatch).not.toHaveBeenCalled();
	await act(async () => {
		props().onBusyChange(false);
		props().onClose();
	});
	expect(mockConfirm).not.toHaveBeenCalled();
	expect(mockBack).toHaveBeenCalledTimes(1);
});
