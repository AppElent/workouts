import { api } from "@convex/_generated/api";
import type { Doc } from "@convex/_generated/dataModel";
import type { Exercise } from "@foundry/core/exercises";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { type FunctionReference, getFunctionName } from "convex/server";
import { afterEach, expect, it, vi } from "vitest";
import { LocaleProvider } from "#/lib/i18n";
import { SessionSummary } from "./SessionSummary";

const repeat = vi.fn();
const confirm = vi.fn();
const navigate = vi.fn();
const queryResults = vi.hoisted(() => new Map<string, unknown>());
vi.mock("convex/react", () => ({
	useMutation: () => repeat,
	useQuery: (ref: FunctionReference<"query">) =>
		queryResults.get(getFunctionName(ref)) ?? [],
}));
vi.mock("@tanstack/react-router", () => ({
	useNavigate: () => navigate,
	Link: ({ children }: { children: React.ReactNode }) => (
		<a href="/">{children}</a>
	),
}));
vi.mock("#/components/ui/confirm-dialog", () => ({
	useConfirm: () => confirm,
}));
vi.mock("#/components/ui/toast", () => ({
	useToast: () => ({ error: vi.fn() }),
}));

afterEach(() => {
	cleanup();
	queryResults.clear();
});

const exerciseId = "shipped:exercise:barbell-bench-press";
const session = {
	_id: "session-1",
	status: "completed",
	startTime: Date.UTC(2026, 10, 25, 18),
	endTime: Date.UTC(2026, 10, 25, 19),
} as Doc<"workoutSessions">;
const exerciseMap = new Map([
	[exerciseId, { _id: exerciseId, name: "Bench Press" } as unknown as Exercise],
]);

function set(id: string, weight: number, unit: "kg" | "lbs") {
	return {
		_id: id,
		exerciseId,
		setNumber: 1,
		reps: 5,
		weight,
		unit,
		setType: "working",
	} as Doc<"sets">;
}

it("labels each set chip with the set's own unit", () => {
	render(
		<LocaleProvider initialLocale="en">
			<SessionSummary
				session={session}
				sets={[set("a", 60, "kg"), set("b", 135, "lbs"), set("c", 0, "kg")]}
				exerciseMap={exerciseMap}
			/>
		</LocaleProvider>,
	);
	expect(screen.getByText(/1\. 60kg ×/)).toBeTruthy();
	expect(screen.getByText(/2\. 135lbs ×/)).toBeTruthy();
	expect(screen.getByText(/3\. BW ×/)).toBeTruthy();
	expect(screen.queryByText(/135kg/)).toBeNull();
});

function renderSummary() {
	return render(
		<LocaleProvider initialLocale="en">
			<SessionSummary
				session={session}
				sets={[set("a", 60, "kg")]}
				exerciseMap={exerciseMap}
			/>
		</LocaleProvider>,
	);
}

it("keeps the WODs block 32 px clear of the action buttons", () => {
	queryResults.set(getFunctionName(api.wods.list), [
		{ _id: "wod-1", name: "Fran", type: "forTime" },
	]);
	queryResults.set(getFunctionName(api.wodResults.listForSession), [
		{ _id: "result-1", wodId: "wod-1", timeSeconds: 300, rxScaled: "rx" },
	]);
	renderSummary();
	const wodBlock = screen.getByText("Fran").closest(".flex-col");
	expect(wodBlock?.className).toContain("mb-8");
	expect(wodBlock?.nextElementSibling?.textContent).toMatch(/Home/);
});

it("leaves the exercise block as the last spacer without a WOD result", () => {
	renderSummary();
	expect(screen.queryByText("Fran")).toBeNull();
	const exerciseBlock = screen.getByText("Bench Press").closest(".mb-8");
	expect(exerciseBlock?.nextElementSibling?.textContent).toMatch(/Home/);
});

it("shows a verified record and no exercise change on a first attempt", () => {
	queryResults.set(getFunctionName(api.workoutSessions.previous), {
		date: session.startTime - 86400000,
		durationSeconds: 2400,
		sets: [],
	});
	const current = {
		...session,
		exercises: [
			{
				exerciseId,
				plannedSets: [],
				references: { measured: null, estimated: null, manual: null },
			},
		],
	};
	render(
		<LocaleProvider initialLocale="en">
			<SessionSummary
				session={current}
				sets={[
					{ ...set("single", 80, "kg"), reps: 1, performanceVerified: true },
				]}
				exerciseMap={
					new Map([
						[
							exerciseId,
							{
								...exerciseMap.get(exerciseId),
								equipment: "barbell",
							} as Exercise,
						],
					])
				}
			/>
		</LocaleProvider>,
	);
	expect(screen.getByText("Records")).toBeTruthy();
	expect(screen.getByText(/Measured 1RM/)).toBeTruthy();
	expect(screen.queryByText("New")).toBeNull();
});
it("offers resume and stays on the summary when declined", async () => {
	repeat.mockResolvedValueOnce({ sessionId: "active", existing: true });
	confirm.mockResolvedValueOnce(false);
	renderSummary();
	fireEvent.click(screen.getByRole("button", { name: "Repeat" }));
	await waitFor(() =>
		expect(confirm).toHaveBeenCalledWith(
			expect.objectContaining({ confirmLabel: "Resume" }),
		),
	);
	expect(navigate).not.toHaveBeenCalled();
});

it("saves the name from the session options without starting a workout", async () => {
	renderSummary();
	fireEvent.click(screen.getByRole("button", { name: "Session options" }));
	fireEvent.click(await screen.findByText("Edit"));
	fireEvent.change(screen.getByLabelText("Session name"), {
		target: { value: "New name" },
	});
	fireEvent.click(screen.getByRole("button", { name: "Save" }));
	await waitFor(() =>
		expect(repeat).toHaveBeenCalledWith({ id: session._id, name: "New name" }),
	);
	expect(navigate).not.toHaveBeenCalled();
});

it.each([
	[
		"nl",
		"Delen",
		"Krachttraining · 42 min · 1 werkset",
		"PNG downloaden",
		"Annuleren",
	],
	[
		"en",
		"Share",
		"Strength session · 42 min · 1 working set",
		"Download PNG",
		"Cancel",
	],
] as const)(
	"previews only verified work and downloads the same bytes in %s",
	async (locale, open, alt, action, cancel) => {
		const drawn: string[] = [];
		const png = "data:image/png;base64,AAAA";
		const context = vi
			.spyOn(HTMLCanvasElement.prototype, "getContext")
			.mockReturnValue({
				fillRect: vi.fn(),
				fillText: (text: string) => drawn.push(text),
			} as unknown as CanvasRenderingContext2D);
		const encode = vi
			.spyOn(HTMLCanvasElement.prototype, "toDataURL")
			.mockReturnValue(png);
		const download = vi
			.spyOn(HTMLAnchorElement.prototype, "click")
			.mockImplementation(() => {});
		try {
			const saved = {
				...session,
				name: "PRIVATE-NAME",
				endTime: session.startTime + 42 * 60000 + 59999,
			};
			const logged = {
				...set("PRIVATE-ID", 987, "kg"),
				notes: "PRIVATE-NOTE",
				performanceVerified: true,
			};
			render(
				<LocaleProvider initialLocale={locale}>
					<SessionSummary
						session={saved}
						sets={[
							logged,
							{ ...logged, _id: set("b", 20, "kg")._id, setType: "warmup" },
							set("legacy", 88, "kg"),
						]}
						exerciseMap={exerciseMap}
					/>
				</LocaleProvider>,
			);
			fireEvent.click(screen.getByText(open));
			const preview = await screen.findByAltText(alt);
			expect(drawn.sort()).toEqual(alt.split(" · ").sort());
			expect(preview.getAttribute("src")).toBe(png);
			fireEvent.click(screen.getByText(cancel));
			expect(download).not.toHaveBeenCalled();
			fireEvent.click(screen.getByText(open));
			fireEvent.load(await screen.findByAltText(alt));
			fireEvent.click(screen.getByText(action));
			expect(download.mock.instances[0]).toMatchObject({
				href: png,
				download: "session.png",
			});
		} finally {
			context.mockRestore();
			encode.mockRestore();
			download.mockRestore();
		}
	},
);
