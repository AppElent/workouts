import type { Doc } from "@convex/_generated/dataModel";
import {
	cleanup,
	render as renderWithoutLocale,
	screen,
} from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { LocaleProvider } from "#/lib/i18n";
import { SetCard } from "./SetCard";
import { SetRow } from "./SetRow";

function render(ui: ReactElement) {
	return renderWithoutLocale(ui, {
		wrapper: ({ children }) => (
			<LocaleProvider initialLocale="en">{children}</LocaleProvider>
		),
	});
}

afterEach(cleanup);

const set = {
	_id: "set-1",
	exerciseId: "shipped:exercise:barbell-bench-press",
	setNumber: 1,
	reps: 8,
	weight: 60,
	unit: "kg",
	setType: "working",
} as Doc<"sets">;

function renderRow(value: Doc<"sets">) {
	render(
		<table>
			<tbody>
				<SetRow set={value} timed={false} onEdit={vi.fn()} />
			</tbody>
		</table>,
	);
}

it("shows a set's note in its type cell", () => {
	renderRow({ ...set, notes: "Narrow grip" });
	const note = screen.getByText("Narrow grip");
	expect(note.closest("td")?.textContent).toBe("WorkingNarrow grip");
});

it("adds nothing to the row of a set without a note", () => {
	renderRow(set);
	expect(screen.getByText("Working").closest("td")?.textContent).toBe(
		"Working",
	);
});

it("shows and speaks a set's note on its card", () => {
	render(
		<SetCard
			set={{ ...set, notes: "Narrow grip" }}
			timed={false}
			onEdit={vi.fn()}
		/>,
	);
	expect(screen.getByText("Narrow grip")).toBeTruthy();
	expect(
		screen.getByRole("button", { name: "Edit set 1, note: Narrow grip" }),
	).toBeTruthy();
});

it("adds nothing to the card of a set without a note", () => {
	render(<SetCard set={set} timed={false} onEdit={vi.fn()} />);
	const card = screen.getByRole("button", { name: "Edit set 1" });
	expect(card.querySelector("p")).toBeNull();
});

it("shows a hold's count in seconds, whichever exercise it is", () => {
	render(<SetCard set={{ ...set, reps: 45 }} timed onEdit={vi.fn()} />);
	expect(screen.getByText(/45 ?s/)).toBeTruthy();
});
