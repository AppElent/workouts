import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useLocalDay } from "./useToday";

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
});

it("picks up a time zone change on the same date when the tab returns", () => {
	vi.useFakeTimers({ now: new Date(2027, 0, 3, 12, 0, 0) });
	const offset = vi
		.spyOn(Date.prototype, "getTimezoneOffset")
		.mockReturnValue(-60);
	const { result } = renderHook(() => useLocalDay());
	expect(result.current.utcOffsetMinutes).toBe(60);

	offset.mockReturnValue(-120);
	act(() => {
		window.dispatchEvent(new Event("focus"));
	});
	expect(result.current.utcOffsetMinutes).toBe(120);
});
