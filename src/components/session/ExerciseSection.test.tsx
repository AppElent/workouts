import type { Doc, Id } from "@convex/_generated/dataModel";
import { SHIPPED_EXERCISES } from "@foundry/core/exercises";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LocaleProvider } from "#/lib/i18n";
import { ExerciseSection } from "./ExerciseSection";

const { add, rest, error } = vi.hoisted(() => ({
	add: vi.fn(),
	rest: vi.fn(),
	error: vi.fn(),
}));
vi.mock("convex/react", () => ({
	useMutation: () => add,
	useQuery: () => null,
}));
vi.mock("./RestTimer", () => ({ useRestTimer: () => ({ start: rest }) }));
vi.mock("#/components/ui/toast", () => ({ useToast: () => ({ error }) }));
afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

const exercise = SHIPPED_EXERCISES[0];
const first = {
	_id: "first",
	exerciseId: exercise._id,
	setNumber: 1,
	weight: 60,
	reps: 5,
	plannedReps: 5,
	unit: "kg",
	setType: "working",
} as Doc<"sets">;
function editor(
	repeated: Doc<"sets"> | null,
	targets = [5, 8],
	plannedWeight = 60,
	equipment = exercise.equipment,
) {
	return (
		<LocaleProvider initialLocale="en">
			<ExerciseSection
				exercise={{ ...exercise, equipment }}
				sessionId={"session" as Id<"workoutSessions">}
				sets={[first]}
				plannedSets={targets.map((reps) => ({
					reps,
					weight: plannedWeight,
					unit: "kg",
				}))}
				repeated={repeated}
				busy={false}
				onEditSet={vi.fn()}
				write={async (action) => {
					await action();
					return true;
				}}
			/>
		</LocaleProvider>
	);
}
const log = () =>
	fireEvent.click(
		screen.getAllByRole("button", { name: "Log set" })[0] as HTMLElement,
	);

it("freezes the target with the operation through a lost response and changing plan", async () => {
	const view = render(editor(null));
	add.mockRejectedValueOnce(new Error("offline"));
	fireEvent.change(screen.getByLabelText("Reps"), { target: { value: "5" } });
	log();
	await waitFor(() => expect(error).toHaveBeenCalled());
	expect(add.mock.calls[0]?.[0]).toMatchObject({ reps: 5, plannedReps: 8 });
	view.rerender(editor(null, [5, 10]));
	log();
	await waitFor(() => expect(rest).toHaveBeenCalled());
	expect(add.mock.calls[1]).toEqual(add.mock.calls[0]);
});

it("leaves a repeated set free and restores the target after saving it", async () => {
	render(editor(first));
	log();
	await waitFor(() => expect(rest).toHaveBeenCalled());
	expect(add.mock.calls[0]?.[0]).not.toHaveProperty("plannedReps");
	log();
	await waitFor(() => expect(rest).toHaveBeenCalledTimes(2));
	expect(add.mock.calls[1]?.[0]).toMatchObject({ plannedReps: 8 });
});

it.each([
	["barbell", 0, 60],
	["barbell", 70, 70],
	["bodyweight", 0, 0],
] as const)(
	"reopens %s with planned load %i at %i kg and keeps the rep target",
	async (equipment, plannedWeight, weight) => {
		render(editor(null, [5, 8], plannedWeight, equipment));
		log();
		await waitFor(() => expect(rest).toHaveBeenCalled());
		expect(add.mock.calls[0]?.[0]).toMatchObject({
			weight,
			reps: 8,
			plannedReps: 8,
		});
	},
);
