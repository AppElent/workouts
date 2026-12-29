import {
	act,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ToastHost } from "#/components/ui/toast";
import { type Locale, LocaleProvider } from "#/lib/i18n";
import { WeeklyCheckIn } from "./WeeklyCheckIn";

const mocks = vi.hoisted(() => ({
	checkIn: undefined as unknown,
	queries: [] as unknown[],
	calls: {} as Record<string, unknown[]>,
}));

vi.mock("@convex/_generated/api", () => ({
	api: {
		energyBalance: {
			checkIn: "checkIn",
			accept: "accept",
			setGoalRate: "setGoalRate",
			setDayCounted: "setDayCounted",
		},
		bodyMetrics: { add: "add" },
	},
}));
vi.mock("convex/react", () => ({
	useQuery: (_query: string, args: unknown) => {
		mocks.queries.push(args);
		return mocks.checkIn;
	},
	useMutation: (name: string) => async (args: unknown) => {
		mocks.calls[name] = [...(mocks.calls[name] ?? []), args];
		return null;
	},
}));

const counts = {
	from: "2026-12-11",
	to: "2026-12-31",
	completeDays: 14,
	weighInDays: 9,
};
const ready = {
	estimate: {
		...counts,
		status: "ready",
		averageIntake: 2300,
		expenditure: 2540,
		trendWeight: 81.2,
		weeklyChangeKg: -0.4,
		proposedTarget: 2270,
		floored: false,
		lowDays: ["2026-12-21"],
	},
	goalRate: 0,
	weighedInToday: true,
	todayWeight: 81.4,
	weighInDaysTomorrow: 9,
	effectiveFrom: "2027-01-04",
	currentTarget: 2000,
	applied: false,
};

function renderCard(locale: Locale = "en") {
	render(
		<LocaleProvider initialLocale={locale}>
			<ToastHost>
				<WeeklyCheckIn />
			</ToastHost>
		</LocaleProvider>,
	);
}

beforeEach(() => {
	mocks.checkIn = undefined;
	mocks.queries = [];
	mocks.calls = {};
});
afterEach(() => vi.useRealTimers());

it("shows the proposal and applies it with the shown target", async () => {
	mocks.checkIn = ready;
	renderCard();
	expect(screen.getByText("2,540")).toBeTruthy();
	expect(screen.getByText("▼ 0.4 kg a week", { exact: false })).toBeTruthy();
	expect(screen.getByText("kcal · now 2,000")).toBeTruthy();

	fireEvent.click(
		screen.getByRole("radio", { name: "Lose half a kilo a week" }),
	);
	fireEvent.click(screen.getByRole("button", { name: "Don't count them" }));
	fireEvent.click(screen.getByRole("button", { name: /^Apply from/ }));
	await waitFor(() => {
		expect(mocks.calls.setGoalRate).toEqual([{ goalRate: -0.5 }]);
		expect(mocks.calls.setDayCounted).toEqual([
			{ date: "2026-12-21", counted: false },
		]);
		expect(mocks.calls.accept).toEqual([
			expect.objectContaining({ proposedTarget: 2270 }),
		]);
	});
});

it("shows a check-in applied on the phone without offering it again", () => {
	mocks.checkIn = { ...ready, applied: true, currentTarget: 2270 };
	renderCard("nl");
	expect(screen.getByText(/^✓ Nieuw doel vanaf/)).toBeTruthy();
	expect(screen.getByText("2.270")).toBeTruthy();
	expect(screen.queryByRole("button", { name: /^Toepassen/ })).toBeNull();
	expect(screen.queryByRole("radio")).toBeNull();
	expect(screen.queryByTestId("check-in-low-days")).toBeNull();
});

it("says what is missing and saves a weigh-in typed with a comma", async () => {
	mocks.checkIn = {
		...ready,
		weighedInToday: false,
		estimate: {
			...counts,
			completeDays: 6,
			weighInDays: 2,
			status: "notEnoughData",
			missing: { completeDays: 4, weighIns: 2 },
		},
	};
	renderCard("nl");
	expect(
		screen.getByText(
			"Nog 4 complete dagen en 2 weegmomenten nodig om je verbruik te schatten.",
		),
	).toBeTruthy();
	expect(
		screen.getByRole("progressbar", { name: "Complete dagen" }),
	).toBeTruthy();

	const field = screen.getByLabelText("Gewicht vandaag in kilo");
	fireEvent.change(field, { target: { value: "8,14" } });
	expect(field.getAttribute("aria-invalid")).toBe("true");
	expect(
		document.getElementById(field.getAttribute("aria-describedby") ?? ""),
	).toHaveProperty("textContent", "Vul een gewicht tussen 20 en 400 kg in.");
	expect(
		(screen.getByRole("button", { name: "Opslaan" }) as HTMLButtonElement)
			.disabled,
	).toBe(true);

	fireEvent.change(field, { target: { value: "81,4" } });
	expect(field.getAttribute("aria-invalid")).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "Opslaan" }));
	await waitFor(() =>
		expect(mocks.calls.add).toEqual([{ weight: 81.4, unit: "kg" }]),
	);
});

it("confirms today's weigh-in and says it counts from tomorrow (APP-2241)", () => {
	mocks.checkIn = {
		...ready,
		weighedInToday: true,
		todayWeight: 82.4,
		weighInDaysTomorrow: 1,
		estimate: {
			...counts,
			completeDays: 6,
			weighInDays: 0,
			status: "notEnoughData",
			missing: { completeDays: 4, weighIns: 4 },
		},
	};
	renderCard("nl");
	expect(screen.getByText("11 dec – 31 dec")).toBeTruthy();
	expect(
		screen.getByText("Gewicht van vandaag opgeslagen: 82,4 kg"),
	).toBeTruthy();
	expect(
		screen.getByText(
			"Na het weegmoment van vandaag nog 4 complete dagen en 3 weegmomenten nodig om je verbruik te schatten.",
		),
	).toBeTruthy();
	expect(screen.getByText("0 van 4 · +1 morgen")).toBeTruthy();
	expect(screen.queryByLabelText("Gewicht vandaag in kilo")).toBeNull();
});

it("follows the new week at Sunday-to-Monday midnight", async () => {
	vi.useFakeTimers({ now: new Date(2027, 0, 3, 23, 59, 0) });
	mocks.checkIn = ready;
	renderCard();
	expect(mocks.queries.at(-1)).toMatchObject({ today: "2027-01-03" });

	await act(() => vi.advanceTimersByTimeAsync(2 * 60 * 1000));
	expect(mocks.queries.at(-1)).toMatchObject({ today: "2027-01-04" });
});
