import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { PREFERENCE_KEYS, writeLocal } from "../../../local-store/local-store";
import { renderScreen } from "../../../test-support/render-screen";
import { SessionSummaryScreen } from "./session-summary-screen";

const mockOnline = jest.fn(() => true);
const mockActive = jest.fn();
jest.mock("../../../convex/online", () => ({ useOnline: () => mockOnline() }));
const mockReplace = jest.fn();
const mockRepeat = jest.fn();
jest.mock("expo-router", () => ({
	useRouter: () => ({ back: jest.fn(), replace: mockReplace, push: jest.fn() }),
	useLocalSearchParams: () => ({ id: "session-1" }),
	Stack: {
		Screen: ({
			options,
		}: {
			options: { headerRight: () => React.ReactNode };
		}) => options.headerRight(),
	},
}));
jest.mock("convex/react", () => ({ useMutation: () => mockRepeat }));
jest.mock("../../../convex/query-cache", () => ({
	useQuery: () => [],
}));
jest.mock("../../../data/exercises", () => ({
	useExercises: () => [{ _id: "bench", name: "Bench press" }],
}));

const mockSets = jest.fn();
jest.mock("../../../data/session-data", () => ({
	...jest.requireActual("../../../data/session-data"),
	useActiveSession: () => mockActive(),
	useSession: () => ({
		_id: "session-1",
		name: "Push day",
		date: new Date(2026, 10, 18).getTime(),
		startTime: 0,
		endTime: 60_000,
		status: "completed",
	}),
	useSessionSets: () => mockSets(),
}));

const set = (id: string, setNumber: number, notes?: string) => ({
	_id: id,
	exerciseId: "bench",
	setNumber,
	weight: 80,
	unit: "kg",
	reps: 8,
	setType: "working",
	loggedAt: setNumber,
	...(notes === undefined ? {} : { notes }),
});

afterEach(() => {
	writeLocal(PREFERENCE_KEYS.locale, "en");
	mockOnline.mockReturnValue(true);
	mockActive.mockReset();
	mockRepeat.mockClear();
	mockReplace.mockClear();
});

it("shows a set's note under its chip", async () => {
	mockSets.mockReturnValue([set("a", 1, "narrow grip"), set("b", 2)]);
	await renderScreen(<SessionSummaryScreen />);
	expect(screen.getByText("narrow grip")).toBeTruthy();
	expect(screen.getAllByText("80 kg × 8")).toHaveLength(2);
});

describe.each([
	{ locale: "en", reps: "8 reps", best: "Best: 80 kg × 8" },
	{ locale: "nl", reps: "8 herh.", best: "Beste: 80 kg × 8" },
])("the visible chip in $locale", ({ locale, reps, best }) => {
	beforeEach(() => writeLocal(PREFERENCE_KEYS.locale, locale));

	it("names the unit of a weighted set; bodyweight has none", async () => {
		mockSets.mockReturnValue([
			set("a", 1),
			{ ...set("b", 2), weight: 135, reps: 5, unit: "lbs" },
			{ ...set("c", 3), weight: 0 },
		]);
		await renderScreen(<SessionSummaryScreen />);
		expect(screen.getByText("80 kg × 8")).toBeTruthy();
		expect(screen.getByText("135 lbs × 5")).toBeTruthy();
		expect(screen.getByText(reps)).toBeTruthy();
		expect(screen.getByText(best)).toBeTruthy();
	});

	it("puts the unit on a timed hold's added load", async () => {
		mockSets.mockReturnValue([
			{
				...set("a", 1),
				exerciseId: "shipped:exercise:plank",
				weight: 10,
				reps: 30,
				unit: "lbs",
			},
		]);
		await renderScreen(<SessionSummaryScreen />);
		expect(screen.getByText("+10 lbs × 30 s")).toBeTruthy();
	});
});

it("compares and totals kg and lbs sets in one unit", async () => {
	mockSets.mockReturnValue([
		set("a", 1),
		{ ...set("b", 2), weight: 135, reps: 5, unit: "lbs" },
	]);
	await renderScreen(<SessionSummaryScreen />);
	expect(screen.getByText("Best: 80 kg × 8")).toBeTruthy();
	// 80 kg × 8 + 135 lbs (61.23 kg) × 5
	expect(screen.getByText("946 kg")).toBeTruthy();
});

describe.each([
	{ locale: "en", volume: "4,800 kg" },
	{ locale: "nl", volume: "4.800 kg" },
])("the volume tile in $locale", ({ locale, volume }) => {
	beforeEach(() => writeLocal(PREFERENCE_KEYS.locale, locale));

	it("groups the thousands", async () => {
		// 100 kg × 8, six sets
		mockSets.mockReturnValue(
			[1, 2, 3, 4, 5, 6].map((n) => ({ ...set(`s${n}`, n), weight: 100 })),
		);
		await renderScreen(<SessionSummaryScreen />);
		expect(screen.getByText(volume)).toBeTruthy();
	});
});

it("shows the winning set in its own unit", async () => {
	mockSets.mockReturnValue([
		set("a", 1),
		{ ...set("b", 2), weight: 185, reps: 3, unit: "lbs" },
	]);
	await renderScreen(<SessionSummaryScreen />);
	expect(screen.getByText("Best: 185 lbs × 3")).toBeTruthy();
});

describe.each([
	{
		locale: "en",
		plain: "set 1, 80 kilograms, 8 reps",
		noted: "set 2, 80 kilograms, 8 reps, note: narrow grip",
		warmup: "set 3, 20 kilograms, 1 rep, Warm-up",
		pounds: "set 4, 135 pounds, 5 reps",
		bodyweight: "set 1, 8 reps",
		withRpe: "set 1, 80 kilograms, 8 reps, RPE 8.5, note: narrow grip",
	},
	{
		locale: "nl",
		plain: "set 1, 80 kilo, 8 herhalingen",
		noted: "set 2, 80 kilo, 8 herhalingen, notitie: narrow grip",
		warmup: "set 3, 20 kilo, 1 herhaling, Warming-up",
		pounds: "set 4, 135 pond, 5 herhalingen",
		bodyweight: "set 1, 8 herhalingen",
		withRpe: "set 1, 80 kilo, 8 herhalingen, RPE 8,5, notitie: narrow grip",
	},
])("a summary set spoken in $locale", (expected) => {
	beforeEach(() => writeLocal(PREFERENCE_KEYS.locale, expected.locale));

	it("is one accessible element per set, with and without a note", async () => {
		mockSets.mockReturnValue([
			set("a", 1),
			set("b", 2, "narrow grip"),
			{ ...set("c", 3), weight: 20, reps: 1, setType: "warmup" },
			{ ...set("d", 4), weight: 135, reps: 5, unit: "lbs" },
		]);
		await renderScreen(<SessionSummaryScreen />);
		expect(screen.getByLabelText(expected.plain)).toBeTruthy();
		expect(screen.getByLabelText(expected.noted)).toBeTruthy();
		expect(screen.getByLabelText(expected.warmup)).toBeTruthy();
		expect(screen.getByLabelText(expected.pounds)).toBeTruthy();
		expect(screen.getAllByLabelText(/^set \d/)).toHaveLength(4);
	});

	it("speaks a set's RPE before its note", async () => {
		mockSets.mockReturnValue([{ ...set("a", 1, "narrow grip"), rpe: 8.5 }]);
		await renderScreen(<SessionSummaryScreen />);
		expect(screen.getByLabelText(expected.withRpe)).toBeTruthy();
	});

	it("says a bodyweight set without a load", async () => {
		mockSets.mockReturnValue([{ ...set("a", 1), weight: 0 }]);
		await renderScreen(<SessionSummaryScreen />);
		expect(screen.getByLabelText(expected.bodyweight)).toBeTruthy();
	});
});

it("repeats from the stored session id and replaces the summary with the new session", async () => {
	mockSets.mockReturnValue([set("a", 1)]);
	mockRepeat.mockResolvedValueOnce({ existing: false, sessionId: "new" });
	await renderScreen(<SessionSummaryScreen />);
	await fireEvent.press(screen.getByRole("button", { name: "Repeat" }));
	expect(mockRepeat).toHaveBeenCalledWith({ id: "session-1" });
	await waitFor(() =>
		expect(mockReplace).toHaveBeenCalledWith({
			pathname: "/session",
			params: { id: "new" },
		}),
	);
});

it("never queues a new workout offline", async () => {
	mockOnline.mockReturnValue(false);
	mockSets.mockReturnValue([set("a", 1)]);
	await renderScreen(<SessionSummaryScreen />);
	await fireEvent.press(screen.getByRole("button", { name: "Repeat" }));
	expect(
		await screen.findByText("Connect to start or save changes."),
	).toBeTruthy();
	expect(mockRepeat).not.toHaveBeenCalled();
	expect(mockReplace).not.toHaveBeenCalled();
});
it("offers the known active session offline without writing", async () => {
	mockOnline.mockReturnValue(false);
	mockActive.mockReturnValue({ _id: "running" });
	mockSets.mockReturnValue([set("a", 1)]);
	await renderScreen(<SessionSummaryScreen />);
	await fireEvent.press(screen.getByRole("button", { name: "Repeat" }));
	await fireEvent.press(await screen.findByText("Resume"));
	await waitFor(() =>
		expect(mockReplace).toHaveBeenCalledWith({
			pathname: "/session",
			params: { id: "running" },
		}),
	);
	expect(mockRepeat).not.toHaveBeenCalled();
});

it.each([true, false])(
	"edits the session name only when connected (online %s)",
	async (online) => {
		mockOnline.mockReturnValue(online);
		mockSets.mockReturnValue([set("a", 1)]);
		await renderScreen(<SessionSummaryScreen />);
		await fireEvent.press(
			screen.getByRole("button", { name: "Session options" }),
		);
		await fireEvent.press(await screen.findByText("Edit"));
		await fireEvent.changeText(
			screen.getByDisplayValue("Push day"),
			"New name",
		);
		await fireEvent.press(screen.getByRole("button", { name: "Save" }));
		if (online)
			expect(mockRepeat).toHaveBeenCalledWith({
				id: "session-1",
				name: "New name",
			});
		else {
			expect(mockRepeat).not.toHaveBeenCalled();
			expect(screen.getByDisplayValue("New name")).toBeTruthy();
		}
	},
);

it("offers Share offline only for verified work", async () => {
	mockOnline.mockReturnValue(false);
	const logged = { ...set("a", 1, "PRIVATE-NOTE"), performanceVerified: true };
	mockSets.mockReturnValue([
		set("legacy", 2),
		{ ...logged, setType: "warmup" },
	]);
	const view = await renderScreen(<SessionSummaryScreen />);
	expect(screen.queryByText("Share")).toBeNull();
	mockSets.mockReturnValue([logged]);
	await view.unmount();
	await renderScreen(<SessionSummaryScreen />);
	await fireEvent.press(screen.getByText("Share"));
	expect(screen.getByText("Recipients can keep a copy.")).toBeTruthy();
	await fireEvent.press(screen.getByText("Cancel"));
	expect(screen.queryByText("Share image")).toBeNull();
	expect(mockRepeat).not.toHaveBeenCalled();
});
