import { act, renderHook } from "@testing-library/react-native";
import { useWeekReview } from "./use-week-review";

afterEach(() => jest.useRealTimers());

// Sunday 3 January 2027, a minute before the new week.
const sundayNight = new Date(2027, 0, 3, 23, 59, 0);

it("follows the new week at Sunday-to-Monday midnight", async () => {
	jest.useFakeTimers({ now: sundayNight });
	const { result } = await renderHook(() => useWeekReview(undefined));
	expect(result.current.week).toBe("2026-12-28");

	await act(() => jest.advanceTimersByTime(2 * 60 * 1000));
	expect(result.current.today).toBe("2027-01-04");
	expect(result.current.week).toBe("2027-01-04");
});

it("keeps an older week the person chose", async () => {
	jest.useFakeTimers({ now: sundayNight });
	const { result } = await renderHook(() => useWeekReview("2026-12-14"));
	expect(result.current.week).toBe("2026-12-14");

	await act(() => jest.advanceTimersByTime(2 * 60 * 1000));
	expect(result.current.week).toBe("2026-12-14");

	// Choosing the current week again makes it follow the clock once more.
	await act(() => result.current.setWeek("2027-01-04"));
	expect(result.current.week).toBe("2027-01-04");
});
