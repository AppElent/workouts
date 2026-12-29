import { type NextLoadSuggestion, suggestNextLoad } from "@foundry/core";
import {
	acceptSuggestion,
	acceptSuggestions,
	addExerciseToPlan,
	addSet,
	addSetTemplate,
	addToGroup,
	addWarmup,
	allRows,
	amrapScore,
	applyPercent,
	beginAttempt,
	canSwap,
	chipPercentOf,
	clearManual,
	closeGroup,
	closeOpenClocks,
	confirmKey,
	dissolveGroup,
	type ExerciseFacts,
	emptyPlan,
	failedRows,
	fillFromLast,
	findRow,
	focusExercise,
	type GroupRound,
	groupOfExercise,
	groupWith,
	isValidRow,
	loggedCount,
	manualIsOdd,
	markFailed,
	markLogged,
	moveEntry,
	nextOpenRow,
	nextSetNumber,
	openCount,
	type PlanSet,
	payloadFor,
	recapOf,
	reconcilePlan,
	referenceFor,
	removeExercise,
	removeRow,
	repeatRow,
	resetToPlan,
	restAfterLog,
	restoreRows,
	rowOneRepMax,
	rowsOf,
	type SessionPlan,
	type SetGroup,
	seedPlan,
	sessionExercises,
	setGroupMode,
	setGroupRounds,
	setManual,
	shownLoad,
	shownPercent,
	startClock,
	stepLoad,
	stopClock,
	suggestionFor,
	swapExercise,
	switchUnit,
	takeOutOfGroup,
	targetPercent,
	tickClocks,
	typoCheck,
	updateRow,
	withTypedLoad,
	workedCount,
} from "./session-plan";

const facts = (over: Partial<ExerciseFacts> = {}): ExerciseFacts => ({
	exercise: { equipment: "barbell" },
	bodyweight: false,
	timed: false,
	stepKg: 2.5,
	measured: null,
	estimated: null,
	savedManual: null,
	measuredDate: null,
	last: null,
	...over,
});
const SQUAT = facts({ measured: 120, estimated: 126, measuredDate: 100 });
const CURL = facts({ measured: 60, stepKg: 1 });
const PLAIN = facts();
const PULLUP = facts({
	exercise: { equipment: "bodyweight" },
	bodyweight: true,
});
const PLANK = facts({
	exercise: { equipment: "bodyweight" },
	bodyweight: true,
	timed: true,
});
const TABLE: Record<string, ExerciseFacts> = {
	squat: SQUAT,
	curl: CURL,
	plain: PLAIN,
	pullup: PULLUP,
	press: facts({ measured: 80, last: { kg: 50, reps: 8 } }),
	row: facts({ last: { kg: 40, reps: 10 } }),
};
const lookup = (id: string) => TABLE[id] ?? PLAIN;

const mapZero = (plan: SessionPlan) =>
	rowsOf(plan, "squat").reduce(
		(next, row) => updateRow(next, row.id, { ...row, kg: 0 }),
		plan,
	);
function plannedPlan(
	sets: Record<string, { reps: number; weight: number }[]> = {
		squat: [
			{ reps: 5, weight: 95 },
			{ reps: 5, weight: 95 },
			{ reps: 5, weight: 95 },
		],
	},
) {
	return seedPlan(
		Object.entries(sets).map(([exerciseId, planned]) => ({
			exerciseId,
			plannedSets: planned.map((item) => ({
				...item,
				unit: "kg" as const,
				percentOfOneRepMax: null,
			})),
		})),
		[],
		lookup,
	);
}
const firstOpen = (plan: SessionPlan, id = "squat") =>
	rowsOf(plan, id).find((row) => !row.done) as PlanSet;
function log(plan: SessionPlan, row: PlanSet, serverId = `s-${row.id}`) {
	const attempt = beginAttempt(plan, row.id, `op-${row.id}`) as PlanSet;
	const sent = updateRow(plan, row.id, attempt);
	return markLogged(
		sent,
		row.id,
		serverId,
		attempt.attempt?.setNumber as number,
		lookup(row.exerciseId),
	).plan;
}

describe("seed", () => {
	it("keeps a pound plan in pounds, so it shows and logs as planned (APP-884)", () => {
		const plan = seedPlan(
			[
				{
					exerciseId: "squat",
					plannedSets: [
						{ reps: 5, weight: 135, unit: "lbs", percentOfOneRepMax: null },
					],
				},
			],
			[],
			lookup,
		);
		const row = rowsOf(plan, "squat")[0] as PlanSet;
		expect(row).toMatchObject({ unit: "lbs", typedLbs: 135, done: false });
		expect(row.kg).toBeCloseTo(61.23, 2);
		expect(shownLoad(row)).toBe(135);
		expect(payloadFor(row, 1)).toMatchObject({ weight: 135, unit: "lbs" });
	});
	it("keeps every planned working set when a warm-up was logged elsewhere", () => {
		const server = (
			setNumber: number,
			setType: "warmup" | "working",
			weight: number,
		) => ({
			_id: `s-${setNumber}`,
			exerciseId: "press",
			setNumber,
			reps: 6,
			weight,
			unit: "kg" as const,
			setType,
		});
		const plan = seedPlan(
			[
				{
					exerciseId: "press",
					plannedSets: [1, 2, 3].map(() => ({
						reps: 6,
						weight: 50,
						unit: "kg" as const,
					})),
				},
			],
			[server(1, "warmup", 30), server(2, "working", 50)],
			lookup,
		);
		const rows = rowsOf(plan, "press");
		expect(rows).toHaveLength(4);
		expect(rows.filter((row) => !row.done)).toHaveLength(2);
	});
});

describe("1RM", () => {
	it("uses Epley, and a single is its weight", () => {
		expect(rowOneRepMax({ kg: 100, reps: 1 }, facts())?.value).toBe(100);
		expect(rowOneRepMax({ kg: 95, reps: 5 }, facts())?.value).toBe(110.8);
	});
	it("never counts failed reps, a bodyweight set or an unknown exercise", () => {
		expect(rowOneRepMax({ kg: 100, reps: 0 }, facts())).toBeNull();
		const bodyweight = facts({ exercise: { equipment: "bodyweight" } });
		expect(rowOneRepMax({ kg: 100, reps: 3 }, bodyweight)).toBeNull();
		expect(
			rowOneRepMax({ kg: 100, reps: 3 }, facts({ exercise: null })),
		).toBeNull();
	});
	it("takes percentages from Measured, not Estimated", () => {
		const plan = plannedPlan();
		expect(referenceFor(plan, SQUAT, "squat")).toEqual({
			value: 120,
			source: "measured",
		});
		expect(referenceFor(plan, facts({ estimated: 100 }), "x")).toBeNull();
	});
	it("lets manual override, and undo and correction apply", () => {
		let plan = plannedPlan();
		plan = setManual(plan, "squat", 130, SQUAT).plan;
		expect(referenceFor(plan, SQUAT, "squat")?.source).toBe("manual");
		plan = setManual(plan, "squat", 135, SQUAT).plan;
		expect(referenceFor(plan, SQUAT, "squat")?.value).toBe(135);
		plan = clearManual(plan, "squat", SQUAT).plan;
		expect(referenceFor(plan, SQUAT, "squat")).toEqual({
			value: 120,
			source: "measured",
		});
	});
	it("prefers a saved manual only while newer than Measured, until cleared", () => {
		const saved = facts({
			measured: 120,
			measuredDate: 100,
			savedManual: { value: 130, date: 200 },
		});
		const plan = plannedPlan();
		expect(referenceFor(plan, saved, "squat")?.value).toBe(130);
		expect(
			referenceFor(
				plan,
				{ ...saved, savedManual: { value: 130, date: 50 } },
				"squat",
			)?.value,
		).toBe(120);
		expect(
			referenceFor(clearManual(plan, "squat", saved).plan, saved, "squat")
				?.value,
		).toBe(120);
	});
});

describe("plan weight", () => {
	it("reprices only open sets still at plan weight", () => {
		let plan = plannedPlan();
		const [one, two, three] = rowsOf(plan, "squat") as [
			PlanSet,
			PlanSet,
			PlanSet,
		];
		plan = log(plan, one);
		plan = updateRow(plan, two.id, withTypedLoad(two, 100));
		plan = setManual(plan, "squat", 130, SQUAT).plan;
		expect(findRow(plan, one.id)?.kg).toBe(95);
		expect(findRow(plan, two.id)?.kg).toBe(100);
		expect(findRow(plan, three.id)?.kg).toBe(102.5);
	});
	it("still reprices after a reps-only edit", () => {
		let plan = plannedPlan();
		const row = firstOpen(plan);
		plan = updateRow(plan, row.id, { ...row, reps: 8 });
		plan = setManual(plan, "squat", 130, SQUAT).plan;
		expect(findRow(plan, row.id)).toMatchObject({ kg: 102.5, reps: 8 });
	});
	it("never reprices an edited repeat", () => {
		let plan = plannedPlan();
		const row = firstOpen(plan);
		plan = repeatRow(log(plan, row), row.id).plan;
		const copy = rowsOf(plan, "squat").find(
			(item) => item.free && !item.done,
		) as PlanSet;
		plan = updateRow(plan, copy.id, withTypedLoad(copy, 90));
		plan = setManual(plan, "squat", 130, SQUAT).plan;
		expect(findRow(plan, copy.id)?.kg).toBe(90);
	});
	it("returns to plan from any edit", () => {
		const plan = plannedPlan();
		const row = firstOpen(plan);
		const edited = applyPercent({ ...row, reps: 3 }, 90, { value: 120 }, SQUAT);
		expect(edited).toMatchObject({ kg: 107.5, percent: 90, reps: 3 });
		expect(resetToPlan(edited)).toMatchObject({ kg: 95, reps: 5 });
	});
});

describe("units", () => {
	const row = (): PlanSet => firstOpen(plannedPlan());
	it("never changes the stored load, there and back", () => {
		const start = row();
		const lbs = switchUnit(start, "lbs", SQUAT);
		expect(lbs.kg).toBe(95);
		expect(shownLoad(lbs)).toBe(209.4);
		expect(switchUnit(lbs, "kg", SQUAT).kg).toBe(95);
	});
	it("also holds for logged sets", () => {
		const start = plannedPlan();
		const plan = log(start, firstOpen(start));
		const logged = rowsOf(plan, "squat")[0] as PlanSet;
		expect(logged.done).toBe(true);
		const there = switchUnit(logged, "lbs", SQUAT);
		expect(there.kg).toBe(logged.kg);
		expect(switchUnit(there, "kg", SQUAT).kg).toBe(logged.kg);
	});
	it("keeps typed lbs as typed, even after switching away", () => {
		const typed = withTypedLoad(switchUnit(row(), "lbs", SQUAT), 137);
		expect(shownLoad(typed)).toBe(137);
		expect(payloadFor(typed, 1)).toMatchObject({ weight: 137, unit: "lbs" });
		const away = switchUnit(typed, "kg", SQUAT);
		expect(shownLoad(switchUnit(away, "lbs", SQUAT))).toBe(137);
	});
	it("keeps kg steps exact and lbs steps on 5 lb", () => {
		expect(stepLoad(row(), 1, SQUAT).kg).toBe(97.5);
		const lbs = stepLoad(switchUnit(row(), "lbs", SQUAT), 1, SQUAT);
		expect(shownLoad(lbs)).toBe(215);
	});
	it.each([
		["bodyweight", PULLUP],
		["seconds", PLANK],
	])("switches added load only from lbs to kg on %s (APP-900)", (_, added) => {
		const lbs = withTypedLoad({ ...row(), unit: "lbs" }, 45);
		const kg = switchUnit(lbs, "kg", added);
		expect(kg).toMatchObject({ unit: "kg", kg: lbs.kg });
		expect(switchUnit(kg, "lbs", added)).toBe(kg);
		const stepped = switchUnit(stepLoad(lbs, 1, added), "kg", added);
		expect(stepped).toMatchObject({ unit: "kg", kg: 22.5 });
	});
	it("references stay kg whatever the set's unit", () => {
		const lbs = switchUnit(row(), "lbs", SQUAT);
		expect(shownPercent(lbs, { value: 120 }, 2.5)).toBe(
			shownPercent(row(), { value: 120 }, 2.5),
		);
	});
	it("carries a load past a set that failed or is still unresolved", () => {
		const planned = [
			{ reps: 5, weight: 95 },
			{ reps: 5, weight: 95 },
			{ reps: 5, weight: 95 },
		];
		const grouped = groupWith(
			plannedPlan({ squat: planned, bench: planned }),
			"squat",
			"bench",
		);
		const rounds = grouped.plan.groups[grouped.groupId as string]?.rounds ?? [];
		const [first, second, third] = rounds.map(
			(round) => round.items[0] as PlanSet,
		) as [PlanSet, PlanSet, PlanSet];
		let plan = markFailed(grouped.plan, second.id, false);
		plan = updateRow(
			plan,
			third.id,
			beginAttempt(plan, third.id, "op-3") as PlanSet,
		);
		plan = updateRow(plan, first.id, { ...first, kg: first.kg + 10 });
		const next = markLogged(plan, first.id, "s-1", 1, SQUAT).plan;
		expect(findRow(next, second.id)?.kg).toBe(second.kg);
		expect(findRow(next, third.id)?.kg).toBe(third.kg);
	});
	it("won't drop an unsaved set by adding its exercise to a clock", () => {
		const planned = [
			{ reps: 5, weight: 95 },
			{ reps: 5, weight: 95 },
		];
		const grouped = groupWith(
			plannedPlan({ squat: planned, bench: planned, row: planned }),
			"squat",
			"bench",
		);
		const id = grouped.groupId as string;
		const clock = setGroupMode(grouped.plan, id, "amrap").plan;
		const later = clock.sets.row?.[1] as PlanSet;
		const failed = markFailed(clock, later.id, false);
		const result = addToGroup(failed, id, "row");
		expect(result.refused).toBe(true);
		expect(findRow(result.plan, later.id)?.failed).toBe(true);
		expect(addToGroup(clock, id, "row").refused).toBeFalsy();
	});
	it("carried group weights keep their unit", () => {
		let plan = plannedPlan({
			squat: [
				{ reps: 5, weight: 95 },
				{ reps: 5, weight: 95 },
			],
			curl: [
				{ reps: 12, weight: 40 },
				{ reps: 12, weight: 40 },
			],
		});
		plan = groupWith(plan, "squat", "curl").plan;
		const first = rowsOf(plan, "squat")[0] as PlanSet;
		const typed = withTypedLoad(switchUnit(first, "lbs", SQUAT), 225);
		plan = updateRow(plan, first.id, typed);
		plan = log(plan, typed);
		const later = rowsOf(plan, "squat")[1] as PlanSet;
		expect(later).toMatchObject({ unit: "lbs", typedLbs: 225, carried: true });
		expect(shownLoad(later)).toBe(225);
	});
});

describe("logged percent", () => {
	it("freezes what was lifted, not the percentage that was asked for", () => {
		const plan = plannedPlan();
		const row = applyPercent(firstOpen(plan), 80, { value: 120 }, SQUAT);
		expect(row.kg).toBe(95);
		const next = log(updateRow(plan, row.id, row), row);
		expect(findRow(next, row.id)?.percent).toBe(80);
		// 95 kg of a 120 kg 1RM, not the 80% that was asked for.
		expect(findRow(next, row.id)?.loggedPercent).toBe(79);
	});
	it("leaves a set whose send is unresolved at the load it sent", () => {
		const plan = plannedPlan();
		const row = firstOpen(plan);
		const sent = updateRow(plan, row.id, {
			...(beginAttempt(plan, row.id, "op-1") as PlanSet),
		});
		const next = setManual(sent, "squat", 200, SQUAT).plan;
		expect(findRow(next, row.id)?.kg).toBe(row.kg);
	});
	it("freezes at logging", () => {
		const plan = plannedPlan();
		const row = firstOpen(plan);
		let next = log(plan, row);
		expect(findRow(next, row.id)?.loggedPercent).toBe(79);
		next = setManual(next, "squat", 200, SQUAT).plan;
		const logged = findRow(next, row.id) as PlanSet;
		expect(shownPercent(logged, { value: 200 }, 2.5)).toBe(79);
	});
	it("shows the true percent once a 1RM exists for sets logged before any", () => {
		let plan = seedPlan(
			[
				{
					exerciseId: "plain",
					plannedSets: [{ reps: 5, weight: 50, unit: "kg" }],
				},
			],
			[],
			lookup,
		);
		const row = firstOpen(plan, "plain");
		plan = log(plan, row);
		expect(findRow(plan, row.id)?.loggedPercent).toBeNull();
		plan = setManual(plan, "plain", 100, PLAIN).plan;
		expect(
			shownPercent(findRow(plan, row.id) as PlanSet, { value: 100 }, 2.5),
		).toBe(50);
	});
});

describe("swap", () => {
	const percented = (over: Partial<PlanSet> = {}) => {
		let plan = plannedPlan();
		for (const row of rowsOf(plan, "squat"))
			plan = updateRow(plan, row.id, {
				...applyPercent(row, 80, { value: 120 }, SQUAT),
				...over,
			});
		return plan;
	};
	it("takes the new exercise's percent", () => {
		const plan = swapExercise(
			percented(),
			"squat",
			"press",
			TABLE.press as ExerciseFacts,
		);
		expect(rowsOf(plan.plan, "press")[0]).toMatchObject({
			kg: 65,
			percent: 80,
			reps: 5,
		});
		expect(plan.note?.code).toBe("swapped");
		expect(rowsOf(plan.plan, "squat")).toHaveLength(0);
	});
	it("uses the last result when the set has no percent", () => {
		const plan = swapExercise(
			plannedPlan({ plain: [{ reps: 5, weight: 40 }] }),
			"plain",
			"row",
			TABLE.row as ExerciseFacts,
		);
		expect(rowsOf(plan.plan, "row")[0]).toMatchObject({ kg: 40, reps: 10 });
	});
	it("without a 1RM keeps plan percent and reps, fills last weight, and says so", () => {
		const plan = swapExercise(
			percented(),
			"squat",
			"row",
			TABLE.row as ExerciseFacts,
		);
		expect(rowsOf(plan.plan, "row")[0]).toMatchObject({
			kg: 40,
			percent: 80,
			reps: 5,
		});
		expect(plan.note?.code).toBe("swapLastFilled");
	});
	it("prices a warm-up at half the first work set, or a work set on bodyweight", () => {
		const start = percented();
		const warm = addWarmup(start, "squat", SQUAT).plan;
		const swapped = swapExercise(
			warm,
			"squat",
			"press",
			TABLE.press as ExerciseFacts,
		).plan;
		expect(rowsOf(swapped, "press")[0]).toMatchObject({
			kind: "warmup",
			kg: 32.5,
		});
		const onBody = swapExercise(warm, "squat", "pullup", PULLUP).plan;
		expect(rowsOf(onBody, "pullup")[0]?.kind).toBe("working");
	});
	it("drops lbs on bodyweight and never carries RPE", () => {
		const plan = percented({ unit: "lbs", rpe: 8 });
		const row = rowsOf(
			swapExercise(plan, "squat", "pullup", PULLUP).plan,
			"pullup",
		)[0];
		expect(row).toMatchObject({ unit: "kg", rpe: null });
		const row2 = rowsOf(
			swapExercise(plan, "squat", "press", TABLE.press as ExerciseFacts).plan,
			"press",
		)[0];
		expect(row2?.rpe).toBeNull();
	});
	it("restores the plan exactly on swapping back", () => {
		const start = plannedPlan();
		const before = rowsOf(start, "squat");
		const there = swapExercise(
			start,
			"squat",
			"press",
			TABLE.press as ExerciseFacts,
		).plan;
		const back = swapExercise(there, "press", "squat", SQUAT).plan;
		expect(rowsOf(back, "squat")).toEqual(before);
		expect(sessionExercises(back)).toEqual(["squat"]);
	});
	it("allows swapping onto logged-only, refuses onto open sets", () => {
		let plan = plannedPlan({
			squat: [{ reps: 5, weight: 95 }],
			press: [{ reps: 5, weight: 60 }],
		});
		expect(canSwap(plan, "squat", "press")).toEqual({
			ok: false,
			code: "swapHasOpen",
		});
		expect(
			swapExercise(plan, "squat", "press", TABLE.press as ExerciseFacts)
				.refused,
		).toBe(true);
		plan = log(plan, firstOpen(plan, "press"));
		const swapped = swapExercise(
			plan,
			"squat",
			"press",
			TABLE.press as ExerciseFacts,
		).plan;
		const rows = rowsOf(swapped, "press");
		expect(rows.filter((row) => row.done)).toHaveLength(1);
		expect(rows.filter((row) => !row.done)).toHaveLength(1);
		expect(sessionExercises(swapped)).toEqual(["press"]);
	});
});

describe("groups", () => {
	const two = () =>
		plannedPlan({
			squat: [
				{ reps: 5, weight: 95 },
				{ reps: 5, weight: 95 },
				{ reps: 5, weight: 95 },
			],
			curl: [{ reps: 12, weight: 40 }],
		});
	it("keeps an exercise solo or grouped, never both", () => {
		const plan = groupWith(two(), "squat", "curl").plan;
		expect(plan.sets.squat).toBeUndefined();
		expect(groupOfExercise(plan, "squat")).toBeDefined();
		expect(sessionExercises(plan)).toEqual(["squat", "curl"]);
	});
	it("repeats a working set, not a warm-up, when a round is added", () => {
		const warm = addWarmup(two(), "squat", SQUAT).plan;
		const grouped = groupWith(warm, "squat", "curl");
		const added = setGroupRounds(grouped.plan, grouped.groupId as string, 1);
		const rounds = added.plan.groups[grouped.groupId as string]?.rounds ?? [];
		const lastRound = rounds[rounds.length - 1];
		expect(lastRound?.items.every((row) => row.kind !== "warmup")).toBe(true);
	});
	it("states how many sets a group adds", () => {
		const result = groupWith(two(), "squat", "curl");
		expect(result.note).toEqual({
			code: "groupedAdded",
			values: { rounds: 3, count: 2 },
		});
	});
	it("invents no sets for a fully logged exercise", () => {
		let plan = plannedPlan({
			squat: [{ reps: 5, weight: 95 }],
			curl: [{ reps: 12, weight: 40 }],
			press: [{ reps: 5, weight: 60 }],
		});
		const grouped = groupWith(plan, "squat", "curl");
		plan = log(grouped.plan, firstOpen(grouped.plan, "squat"));
		plan = log(plan, firstOpen(plan, "press"), "press-1");
		const added = addToGroup(plan, grouped.groupId as string, "press");
		expect(rowsOf(added.plan, "press")).toHaveLength(1);
		expect(rowsOf(added.plan, "press").every((row) => row.done)).toBe(true);
		expect(added.note?.code).toBe("addedToGroup");
	});
	it("says how many sets adding to a group creates", () => {
		const plan = plannedPlan({
			squat: [
				{ reps: 5, weight: 95 },
				{ reps: 5, weight: 95 },
			],
			curl: [
				{ reps: 12, weight: 40 },
				{ reps: 12, weight: 40 },
			],
			press: [{ reps: 5, weight: 60 }],
		});
		const grouped = groupWith(plan, "squat", "curl");
		const added = addToGroup(grouped.plan, grouped.groupId as string, "press");
		expect(rowsOf(added.plan, "press")).toHaveLength(2);
		expect(added.note).toEqual({
			code: "addedToGroupWithSet",
			values: { added: 1 },
		});
	});
	it("loses no exercise switching mode and restores per-round edits", () => {
		const grouped = groupWith(two(), "squat", "curl");
		const id = grouped.groupId as string;
		const round2 = rowsOf(grouped.plan, "squat")[1] as PlanSet;
		const edited = updateRow(grouped.plan, round2.id, { ...round2, reps: 8 });
		const amrap = setGroupMode(edited, id, "amrap").plan;
		expect(sessionExercises(amrap)).toEqual(["squat", "curl"]);
		expect(amrap.groups[id]?.rounds).toHaveLength(1);
		const back = setGroupMode(amrap, id, "rounds").plan;
		expect(findRow(back, round2.id)?.reps).toBe(8);
		expect(back.groups[id]?.rounds).toHaveLength(3);
	});
	it("keeps an exercise added on the clock when going back to rounds", () => {
		const planned = [
			{ reps: 5, weight: 95 },
			{ reps: 5, weight: 95 },
			{ reps: 5, weight: 95 },
		];
		const grouped = groupWith(
			plannedPlan({ squat: planned, bench: planned, row: planned }),
			"squat",
			"bench",
		);
		const id = grouped.groupId as string;
		const squat = rowsOf(grouped.plan, "squat");
		const clock = setGroupMode(grouped.plan, id, "amrap").plan;
		const added = addToGroup(clock, id, "row").plan;
		const row = rowsOf(added, "row")[0] as PlanSet;
		const base = squat[0] as PlanSet;
		let plan = updateRow(added, row.id, { ...row, kg: 75, reps: 8 });
		plan = updateRow(plan, base.id, { ...base, reps: 9 });
		const back = setGroupMode(plan, id, "rounds").plan;
		expect(back.groups[id]?.rounds).toHaveLength(3);
		expect(findRow(back, row.id)).toMatchObject({ kg: 75, reps: 8 });
		expect(findRow(back, base.id)?.reps).toBe(9);
		expect(rowsOf(back, "row")).toHaveLength(3);
		expect(rowsOf(back, "squat").map((item) => item.id)).toEqual(
			squat.map((item) => item.id),
		);
	});
	it("locks the mode once a set is logged", () => {
		const grouped = groupWith(two(), "squat", "curl");
		const id = grouped.groupId as string;
		const plan = log(grouped.plan, firstOpen(grouped.plan));
		expect(setGroupMode(plan, id, "amrap").refused).toBe(true);
	});
	it("refuses to ungroup a closed AMRAP", () => {
		const grouped = groupWith(two(), "squat", "curl");
		const id = grouped.groupId as string;
		let plan = setGroupMode(grouped.plan, id, "amrap").plan;
		plan = startClock(plan, id, 1000).plan;
		plan = log(plan, firstOpen(plan));
		plan = closeGroup(plan, id);
		expect(plan.groups[id]?.state).toBe("closed");
		expect(takeOutOfGroup(plan, "squat").refused).toBe(true);
		expect(dissolveGroup(plan, id).refused).toBe(true);
	});
	it("dissolves into solo exercises and keeps every set", () => {
		const grouped = groupWith(two(), "squat", "curl");
		const before = allRows(grouped.plan).length;
		const plan = dissolveGroup(grouped.plan, grouped.groupId as string).plan;
		expect(Object.keys(plan.groups)).toHaveLength(0);
		expect(allRows(plan)).toHaveLength(before);
	});
	describe("keeps every exercise in the session (APP-215)", () => {
		const three = () => {
			const grouped = groupWith(
				plannedPlan({
					squat: [{ reps: 5, weight: 95 }],
					curl: [{ reps: 12, weight: 40 }],
					press: [{ reps: 5, weight: 60 }],
				}),
				"squat",
				"curl",
			);
			const id = grouped.groupId as string;
			return { id, plan: addToGroup(grouped.plan, id, "press").plan };
		};
		it("when the last set of a grouped exercise is deleted", () => {
			const { id, plan } = three();
			const press = rowsOf(plan, "press")[0] as PlanSet;
			const next = removeRow(plan, press.id);
			expect(sessionExercises(next)).toEqual(["squat", "curl", "press"]);
			expect(next.order).toEqual([
				{ kind: "group", groupId: id },
				{ kind: "exercise", exerciseId: "press" },
			]);
			expect(next.sets.press).toEqual([]);
		});
		it("when a grouped exercise's last set is deleted elsewhere", () => {
			const { plan } = three();
			const press = rowsOf(plan, "press")[0] as PlanSet;
			const logged = log(plan, press, "press-1");
			const exercises = ["squat", "curl", "press"].map((exerciseId) => ({
				exerciseId,
				plannedSets: [],
			}));
			const next = reconcilePlan(
				logged,
				exercises,
				[],
				lookup,
				new Set(["press-1"]),
			);
			expect(sessionExercises(next)).toEqual(["squat", "curl", "press"]);
			expect(next.sets.press).toEqual([]);
		});
		it("and dissolves a group that is left with one exercise", () => {
			const grouped = groupWith(two(), "squat", "curl");
			const curl = rowsOf(grouped.plan, "curl");
			const next = curl.reduce(
				(plan, row) => removeRow(plan, row.id),
				grouped.plan,
			);
			expect(Object.keys(next.groups)).toHaveLength(0);
			expect(sessionExercises(next)).toEqual(["squat", "curl"]);
		});
		it("when grouping an exercise without sets", () => {
			const plan = plannedPlan({
				squat: [{ reps: 5, weight: 95 }],
				curl: [{ reps: 12, weight: 40 }],
			});
			const empty = removeRow(plan, firstOpen(plan, "curl").id);
			const grouped = groupWith(empty, "squat", "curl", lookup);
			expect(sessionExercises(grouped.plan)).toEqual(["squat", "curl"]);
			expect(rowsOf(grouped.plan, "curl")).toMatchObject([
				{ done: false, blank: true },
			]);
		});
		it("when adding an exercise without sets to a group", () => {
			const plan = plannedPlan({
				squat: [{ reps: 5, weight: 95 }],
				curl: [{ reps: 12, weight: 40 }],
				press: [{ reps: 5, weight: 60 }],
			});
			const empty = removeRow(plan, firstOpen(plan, "press").id);
			const grouped = groupWith(empty, "squat", "curl");
			const added = addToGroup(
				grouped.plan,
				grouped.groupId as string,
				"press",
				lookup,
			);
			expect(sessionExercises(added.plan)).toEqual(["squat", "curl", "press"]);
			expect(rowsOf(added.plan, "press")).toHaveLength(1);
			expect(added.note).toEqual({
				code: "addedToGroupWithSet",
				values: { added: 1 },
			});
		});
	});
	it("lists the group in the order the session showed it", () => {
		const grouped = groupWith(two(), "curl", "squat");
		const round = grouped.plan.groups[grouped.groupId as string]?.rounds[0];
		expect(round?.items.map((row) => row.exerciseId)).toEqual([
			"squat",
			"curl",
		]);
	});
	it("repeats every member in rounds an added exercise brings", () => {
		const grouped = groupWith(
			plannedPlan({
				squat: [{ reps: 5, weight: 95 }],
				curl: [{ reps: 12, weight: 40 }],
				press: [
					{ reps: 5, weight: 60 },
					{ reps: 5, weight: 60 },
					{ reps: 5, weight: 60 },
				],
			}),
			"squat",
			"curl",
		);
		const id = grouped.groupId as string;
		const added = addToGroup(grouped.plan, id, "press");
		expect(
			added.plan.groups[id]?.rounds.map((round) =>
				round.items.map((row) => row.exerciseId),
			),
		).toEqual([
			["squat", "curl", "press"],
			["squat", "curl", "press"],
			["squat", "curl", "press"],
		]);
		expect(added.note).toEqual({
			code: "addedToGroupWithSets",
			values: { added: 4 },
		});
	});
	it("takes one out, dissolving a group left with one exercise", () => {
		const grouped = groupWith(two(), "squat", "curl");
		const result = takeOutOfGroup(grouped.plan, "curl");
		expect(Object.keys(result.plan.groups)).toHaveLength(0);
		expect(result.note?.code).toBe("groupDissolved");
		expect(sessionExercises(result.plan).sort()).toEqual(["curl", "squat"]);
	});
	it("refuses a round with logged sets being removed", () => {
		const grouped = groupWith(two(), "squat", "curl");
		const id = grouped.groupId as string;
		let plan = grouped.plan;
		for (const row of allRows(plan)) plan = log(plan, row);
		expect(setGroupRounds(plan, id, -1).refused).toBe(true);
	});
	it("rests only at round completion", () => {
		const grouped = groupWith(two(), "squat", "curl");
		let plan = grouped.plan;
		const round = plan.groups[grouped.groupId as string]?.rounds[0];
		const [first, second] = (round as GroupRound).items as [PlanSet, PlanSet];
		expect(restAfterLog(plan, first.id)).toBeNull();
		plan = log(plan, first);
		expect(restAfterLog(plan, second.id)).toBe(90);
	});
	it("AMRAP adds rounds as they complete, and scores closed rounds", () => {
		const grouped = groupWith(two(), "squat", "curl");
		const id = grouped.groupId as string;
		let plan = setGroupMode(grouped.plan, id, "amrap").plan;
		plan = startClock(plan, id, 1000).plan;
		const round = plan.groups[id]?.rounds[0]?.items as PlanSet[];
		for (const row of round) plan = log(plan, row);
		expect(plan.groups[id]?.rounds).toHaveLength(2);
		plan = log(plan, plan.groups[id]?.rounds[1]?.items[0] as PlanSet);
		plan = closeGroup(plan, id);
		expect(
			amrapScore(plan.groups[id] as NonNullable<SessionPlan["groups"][string]>),
		).toEqual({
			rounds: 1,
			sets: 1,
		});
	});
	it("clock reads from its end time: time over after a restart, resume after a stop", () => {
		const grouped = groupWith(two(), "squat", "curl");
		const id = grouped.groupId as string;
		let plan = setGroupMode(grouped.plan, id, "amrap").plan;
		plan = startClock(plan, id, 0).plan;
		expect(plan.groups[id]?.endsAt).toBe(600_000);
		const stopped = stopClock(plan, id, 100_000);
		expect(stopped.groups[id]?.stoppedRemaining).toBe(500_000);
		expect(startClock(stopped, id, 200_000).plan.groups[id]?.endsAt).toBe(
			700_000,
		);
		plan = tickClocks(plan, 700_000);
		expect(plan.groups[id]).toMatchObject({ state: "timeup", endsAt: null });
	});
	it("keeps the plan when a clock closes with nothing logged", () => {
		const grouped = groupWith(two(), "squat", "curl");
		const id = grouped.groupId as string;
		const idle = setGroupMode(grouped.plan, id, "amrap").plan;
		const running = startClock(idle, id, 0).plan;
		const closed = closeGroup(stopClock(running, id, 100_000), id);
		expect(closed.groups[id]).toMatchObject({
			state: "idle",
			endsAt: null,
			stoppedRemaining: null,
		});
		expect(closed.groups[id]?.rounds).toEqual(idle.groups[id]?.rounds);
	});
	it("runs one clock at a time", () => {
		const plan0 = plannedPlan({
			squat: [{ reps: 5, weight: 95 }],
			curl: [{ reps: 12, weight: 40 }],
			press: [{ reps: 5, weight: 60 }],
			row: [{ reps: 5, weight: 60 }],
		});
		const one = groupWith(plan0, "squat", "curl");
		const two2 = groupWith(one.plan, "press", "row");
		let plan = setGroupMode(two2.plan, one.groupId as string, "amrap").plan;
		plan = setGroupMode(plan, two2.groupId as string, "amrap").plan;
		plan = startClock(plan, one.groupId as string, 0).plan;
		expect(startClock(plan, two2.groupId as string, 0).refused).toBe(true);
		expect(closeOpenClocks(plan).groups[one.groupId as string]?.state).toBe(
			"idle",
		);
	});
});

describe("typo guards", () => {
	const plan = plannedPlan();
	const row = firstOpen(plan);
	it("asks about implausible reps", () => {
		expect(typoCheck(plan, { ...row, reps: 31 }, SQUAT, row)?.kind).toBe(
			"reps",
		);
		expect(typoCheck(plan, { ...row, reps: 11 }, SQUAT, row)?.code).toBe(
			"repsAbovePlan",
		);
	});
	it("takes a long hold at face value", () => {
		expect(typoCheck(plan, { ...row, kg: 0, reps: 90 }, PLANK, row)).toBeNull();
		expect(
			typoCheck(plan, { ...row, kg: 200, reps: 60 }, PLANK, row)?.code,
		).toBe("addedHigh");
	});
	it("asks about an implausibly long hold", () => {
		expect(
			typoCheck(plan, { ...row, kg: 0, reps: 600 }, PLANK, row),
		).toBeNull();
		expect(typoCheck(plan, { ...row, kg: 0, reps: 601 }, PLANK, row)).toEqual({
			kind: "reps",
			code: "holdLong",
			values: { reps: 601 },
		});
	});
	it("asks about implausible load", () => {
		expect(typoCheck(plan, { ...row, kg: 200 }, SQUAT, row)?.kind).toBe("kg");
		expect(typoCheck(plan, { ...row, kg: 30 }, SQUAT, row)?.code).toBe(
			"belowPlan",
		);
		expect(
			typoCheck(plan, { ...row, kg: 140, reps: 1 }, SQUAT, row)?.code,
		).toBe("singleHigh");
	});
	it("needs exactly one confirmation", () => {
		const odd = { ...row, kg: 200 };
		const confirmed = { ...odd, confirmedKey: confirmKey(odd) };
		expect(typoCheck(plan, confirmed, SQUAT, row)).toBeNull();
		expect(
			typoCheck(plan, { ...confirmed, kg: 201 }, SQUAT, row),
		).not.toBeNull();
	});
	it("guards a far-off manual 1RM", () => {
		expect(manualIsOdd(plan, "squat", 400, SQUAT)).toBe(true);
		expect(manualIsOdd(plan, "squat", 130, SQUAT)).toBe(false);
	});
	it("leaves ordinary sets alone", () => {
		expect(typoCheck(plan, row, SQUAT, row)).toBeNull();
		expect(typoCheck(plan, { ...row, reps: 0 }, SQUAT, row)).toBeNull();
	});
});

describe("focus", () => {
	const three = () =>
		plannedPlan({
			squat: [{ reps: 5, weight: 95 }],
			curl: [{ reps: 10, weight: 20 }],
			plain: [{ reps: 8, weight: 40 }],
		});
	const ids = (plan: SessionPlan) =>
		plan.order.map((entry) =>
			entry.kind === "exercise" ? entry.exerciseId : entry.groupId,
		);
	it("moves an upcoming exercise before the current one", () => {
		const plan = focusExercise(three(), "plain");
		expect(ids(plan)).toEqual(["plain", "squat", "curl"]);
		expect(nextOpenRow(plan)?.exerciseId).toBe("plain");
	});
	it("keeps done exercises where they are", () => {
		let plan = three();
		plan = log(plan, firstOpen(plan));
		plan = focusExercise(plan, "plain");
		expect(ids(plan)).toEqual(["squat", "plain", "curl"]);
		expect(nextOpenRow(plan)?.exerciseId).toBe("plain");
	});
	it("leaves the plan alone for the current or a finished exercise", () => {
		let plan = three();
		expect(focusExercise(plan, "squat")).toBe(plan);
		plan = log(plan, firstOpen(plan));
		expect(focusExercise(plan, "squat")).toBe(plan);
	});
});

describe("repeat and add", () => {
	it("lands a repeat after logged sets, without renumbering", () => {
		let plan = plannedPlan();
		const [one, two] = rowsOf(plan, "squat") as [PlanSet, PlanSet];
		plan = log(plan, one);
		plan = log(plan, two);
		plan = repeatRow(plan, one.id).plan;
		const rows = rowsOf(plan, "squat");
		expect(rows.map((row) => row.setNumber)).toEqual([
			1,
			2,
			undefined,
			undefined,
		]);
		expect(rows[2]).toMatchObject({ done: false, kg: 95, reps: 5, free: true });
	});
	it("added sets keep known weight and leave unknown reps empty", () => {
		let plan = addExerciseToPlan(plannedPlan(), "plain", PLAIN).plan;
		const blank = rowsOf(plan, "plain")[0] as PlanSet;
		plan = updateRow(plan, blank.id, { ...blank, kg: 50 });
		plan = addSet(plan, "plain", PLAIN).plan;
		expect(rowsOf(plan, "plain")[1]).toMatchObject({
			kg: 50,
			reps: 0,
			blank: true,
		});
	});
	it("a new exercise starts blank unless last time is known", () => {
		expect(
			rowsOf(addExerciseToPlan(plannedPlan(), "plain", PLAIN).plan, "plain")[0],
		).toMatchObject({
			kg: 0,
			blank: true,
		});
		expect(
			rowsOf(
				addExerciseToPlan(plannedPlan(), "row", TABLE.row as ExerciseFacts)
					.plan,
				"row",
			)[0],
		).toMatchObject({
			kg: 40,
			reps: 10,
		});
	});
	it("does not add an exercise twice", () => {
		expect(addExerciseToPlan(plannedPlan(), "squat", SQUAT).refused).toBe(true);
	});
	it("a blank set needs reps until 0 is entered on purpose", () => {
		const row = rowsOf(
			addExerciseToPlan(plannedPlan(), "plain", PLAIN).plan,
			"plain",
		)[0] as PlanSet;
		expect(isValidRow({ ...row, kg: 50, reps: 0 }, PLAIN)).toBe(false);
		expect(
			isValidRow({ ...row, kg: 50, reps: 0, blank: undefined }, PLAIN),
		).toBe(true);
	});
	it("fills empty rows from last time once", () => {
		const plan = seedPlan(
			[
				{
					exerciseId: "row",
					plannedSets: [{ reps: 8, weight: 0, unit: "kg" }],
				},
			],
			[],
			lookup,
		);
		const filled = fillFromLast(plan, "row", TABLE.row as ExerciseFacts);
		expect(rowsOf(filled, "row")[0]).toMatchObject({ kg: 40, reps: 8 });
		expect(rowsOf(filled, "row")[0]?.blank).toBeUndefined();
		expect(fillFromLast(filled, "row", TABLE.row as ExerciseFacts)).toBe(
			filled,
		);
	});
});

describe("offline", () => {
	it("a failed log stays open with its input until it succeeds", () => {
		let plan = plannedPlan();
		const row = firstOpen(plan);
		const attempt = beginAttempt(plan, row.id, "op-1") as PlanSet;
		plan = updateRow(plan, row.id, attempt);
		plan = markFailed(plan, row.id, true);
		expect(findRow(plan, row.id)).toMatchObject({
			done: false,
			failed: true,
			kg: 95,
		});
		expect(failedRows(plan)).toHaveLength(1);
	});
	it("a retry reuses the operation id and payload", () => {
		let plan = plannedPlan();
		const row = firstOpen(plan);
		plan = updateRow(
			plan,
			row.id,
			beginAttempt(plan, row.id, "op-1") as PlanSet,
		);
		const payload = findRow(plan, row.id)?.attempt?.payload;
		plan = markFailed(plan, row.id, true);
		const retry = beginAttempt(plan, row.id, "op-2") as PlanSet;
		expect(retry.attempt?.operationId).toBe("op-1");
		expect(retry.attempt?.payload).toEqual(payload);
	});
	it("a rejected attempt unlocks input", () => {
		let plan = plannedPlan();
		const row = firstOpen(plan);
		plan = updateRow(
			plan,
			row.id,
			beginAttempt(plan, row.id, "op-1") as PlanSet,
		);
		plan = markFailed(plan, row.id, false);
		expect(findRow(plan, row.id)?.attempt).toBeUndefined();
	});
	it("links a landed attempt to its server set instead of duplicating it", () => {
		let plan = plannedPlan();
		const row = firstOpen(plan);
		plan = updateRow(
			plan,
			row.id,
			beginAttempt(plan, row.id, "op-1") as PlanSet,
		);
		const server = [
			{
				_id: "server-1",
				exerciseId: "squat",
				setNumber: 1,
				reps: 5,
				weight: 95,
				unit: "kg" as const,
				setType: "working" as const,
			},
		];
		// The query can deliver it before the ack or receipt does.
		expect(reconcilePlan(plan, [], server, lookup)).toBe(plan);
		const logged = markLogged(plan, row.id, "server-1", 1, SQUAT).plan;
		expect(reconcilePlan(logged, [], server, lookup)).toBe(logged);
		expect(rowsOf(logged, "squat")).toHaveLength(3);
		expect(findRow(logged, row.id)).toMatchObject({
			done: true,
			setId: "server-1",
		});
	});
});

describe("reconcile", () => {
	const set = (id: string, setNumber: number, weight = 95) => ({
		_id: id,
		exerciseId: "squat",
		setNumber,
		reps: 5,
		weight,
		unit: "kg" as const,
		setType: "working" as const,
	});
	it("takes in a set logged on an exercise it hasn't seen once", () => {
		const next = reconcilePlan(
			emptyPlan(),
			[{ exerciseId: "squat", plannedSets: [] }],
			[set("a", 1)],
			lookup,
		);
		expect(next.sets.squat?.map((row) => row.setId)).toEqual(["a"]);
	});
	it("seeds logged sets, then the rest of the plan", () => {
		const plan = seedPlan(
			[
				{
					exerciseId: "squat",
					plannedSets: [
						{ reps: 5, weight: 95, unit: "kg" },
						{ reps: 5, weight: 95, unit: "kg" },
					],
				},
			],
			[set("a", 1)],
			lookup,
		);
		expect(rowsOf(plan, "squat").map((row) => row.done)).toEqual([true, false]);
	});
	it("adds unknown server sets, copies changes, and drops deleted sets", () => {
		let plan = seedPlan(
			[{ exerciseId: "squat", plannedSets: [] }],
			[set("a", 1)],
			lookup,
		);
		plan = reconcilePlan(plan, [], [set("a", 1, 100), set("b", 2)], lookup);
		expect(rowsOf(plan, "squat").map((row) => row.kg)).toEqual([100, 95]);
		plan = reconcilePlan(plan, [], [set("b", 2)], lookup);
		expect(rowsOf(plan, "squat")).toHaveLength(1);
	});
	it("keeps a just-logged set the query has not delivered yet", () => {
		const plan = plannedPlan();
		const logged = log(plan, firstOpen(plan), "fresh");
		const same = reconcilePlan(logged, [], [], lookup, new Set());
		expect(same).toBe(logged);
	});
	it("does not bring back a removed exercise", () => {
		const removed = removeExercise(plannedPlan(), "squat").plan;
		const next = reconcilePlan(
			removed,
			[{ exerciseId: "squat", plannedSets: [] }],
			[],
			lookup,
		);
		expect(sessionExercises(next)).toEqual([]);
	});
	it("returns the same plan when nothing changed", () => {
		const plan = plannedPlan();
		expect(reconcilePlan(plan, [], [], lookup)).toBe(plan);
	});
	describe("a set logged elsewhere (APP-688)", () => {
		const begin = (plan: SessionPlan, row: PlanSet) =>
			updateRow(plan, row.id, beginAttempt(plan, row.id, "op-1") as PlanSet);
		const ids = (plan: SessionPlan) => rowsOf(plan, "squat").map((r) => r.id);
		const links = (plan: SessionPlan) =>
			rowsOf(plan, "squat").map((r) => r.setId ?? null);

		it("keeps a free drop separate and reconciles the Watch target after a miss", () => {
			const plan = plannedPlan({
				squat: [
					{ weight: 60, reps: 5 },
					{ weight: 60, reps: 8 },
				],
			});
			const remote = [
				{ ...set("first", 1), plannedReps: 5 },
				{ ...set("extra", 2), setType: "drop" as const },
				set("repeat", 4),
			];
			const next = reconcilePlan(plan, [], remote, lookup);
			expect(
				rowsOf(next, "squat")
					.filter((row) => !row.done)
					.map((row) => row.plan?.reps),
			).toEqual([8]);
			const back = reconcilePlan(
				next,
				[],
				[...remote, { ...set("watch", 3), reps: 5, plannedReps: 8 }],
				lookup,
			);
			expect(
				rowsOf(back, "squat").find((row) => row.setId === "watch"),
			).toMatchObject({ reps: 5, plan: { reps: 8 } });
		});

		it("keeps a saved Watch target when reopening and logging a missed set again", () => {
			const plan = seedPlan(
				[],
				[{ ...set("watch", 1), reps: 5, plannedReps: 8 }],
				lookup,
			);
			const logged = rowsOf(plan, "squat")[0] as PlanSet;
			expect(
				payloadFor({ ...logged, done: false, setId: undefined }, 1),
			).toMatchObject({ reps: 5, plannedReps: 8 });
		});
		it("fills the first open planned row and keeps its target", () => {
			const plan = plannedPlan();
			const next = reconcilePlan(
				plan,
				[],
				[
					{
						...set("mcp-1", 1),
						weight: 220,
						unit: "lbs",
						reps: 4,
						rpe: 8,
						plannedReps: 5,
						setType: "failure",
					},
				],
				lookup,
			);
			expect(ids(next)).toEqual(ids(plan));
			const row = rowsOf(next, "squat")[0] as PlanSet;
			expect(row).toMatchObject({
				done: true,
				setId: "mcp-1",
				setNumber: 1,
				reps: 4,
				unit: "lbs",
				typedLbs: 220,
				rpe: 8,
				kind: "failure",
				plan: { kg: 95, reps: 5 },
			});
			expect(row.kg).toBeCloseTo(99.79, 2);
		});
		it("brings its note, and never fills a row with a note typed here", () => {
			const plan = plannedPlan();
			const first = rowsOf(plan, "squat")[0] as PlanSet;
			const noted = updateRow(plan, first.id, { ...first, notes: "belt" });
			const server = { ...set("mcp-1", 1), notes: "narrow grip" };
			const next = reconcilePlan(noted, [], [server], lookup);
			expect(findRow(next, first.id)).toMatchObject({
				done: false,
				notes: "belt",
			});
			const filled = rowsOf(next, "squat").find((r) => r.setId === "mcp-1");
			expect(filled?.notes).toBe("narrow grip");
			// A note changed elsewhere follows, and so does its removal.
			const cleared = reconcilePlan(next, [], [set("mcp-1", 1)], lookup);
			expect(
				rowsOf(cleared, "squat").find((r) => r.setId === "mcp-1")?.notes,
			).toBeUndefined();
			// Rows changed before `edited` was stored count too.
			const legacy = { ...findRow(noted, first.id), edited: undefined };
			expect(
				findRow(
					reconcilePlan(
						{
							...noted,
							sets: {
								...noted.sets,
								squat: rowsOf(noted, "squat").map((r) =>
									r.id === first.id ? (legacy as PlanSet) : r,
								),
							},
						},
						[],
						[server],
						lookup,
					),
					first.id,
				)?.done,
			).toBe(false);
		});
		it("never fills an unlogged warm-up that holds a note", () => {
			const added = addWarmup(plannedPlan(), "squat", SQUAT);
			const row = findRow(added.plan, added.rowId) as PlanSet;
			const noted = updateRow(added.plan, row.id, { ...row, notes: "belt" });
			const logged = markLogged(noted, row.id, "own", 1, SQUAT).plan;
			const unlogged = updateRow(logged, row.id, {
				...(findRow(logged, row.id) as PlanSet),
				done: false,
				setId: undefined,
				setNumber: undefined,
			});
			const next = reconcilePlan(
				unlogged,
				[],
				[{ ...set("mcp-1", 1), setType: "warmup" }],
				lookup,
			);
			expect(findRow(next, row.id)).toMatchObject({
				done: false,
				notes: "belt",
			});
		});
		it("never fills an unlogged row without plan or baseline after reps or RPE were typed (APP-783)", () => {
			const unlog = (plan: SessionPlan, rowId: string) =>
				updateRow(plan, rowId, {
					...(findRow(plan, rowId) as PlanSet),
					done: false,
					setId: undefined,
					setNumber: undefined,
					loggedPercent: undefined,
				});
			// Warm-up with a second untouched warm-up: remote lands on the next eligible row.
			const first = addWarmup(plannedPlan(), "squat", SQUAT);
			const second = addWarmup(first.plan, "squat", SQUAT);
			const editedRow = findRow(second.plan, second.rowId) as PlanSet;
			const edited = updateRow(second.plan, editedRow.id, {
				...editedRow,
				reps: 8,
				rpe: 7,
			});
			const logged = markLogged(edited, editedRow.id, "own", 1, SQUAT).plan;
			const unlogged = unlog(logged, editedRow.id);
			const next = reconcilePlan(
				unlogged,
				[],
				[{ ...set("mcp-1", 1, 50), reps: 5, setType: "warmup" }],
				lookup,
			);
			expect(findRow(next, editedRow.id)).toMatchObject({
				done: false,
				reps: 8,
				rpe: 7,
			});
			expect(findRow(next, first.rowId)).toMatchObject({
				done: true,
				setId: "mcp-1",
			});

			// Blank ad-hoc row with no other open row: remote lands on a new row.
			const blankAdded = addExerciseToPlan(emptyPlan(), "plain", PLAIN);
			const blankRow = findRow(
				blankAdded.plan,
				blankAdded.rowId as string,
			) as PlanSet;
			const typed = updateRow(blankAdded.plan, blankRow.id, {
				...blankRow,
				kg: 60,
				reps: 8,
				rpe: 7,
				blank: undefined,
			});
			const blankLogged = markLogged(
				typed,
				blankRow.id,
				"own-2",
				1,
				PLAIN,
			).plan;
			const blankUnlogged = unlog(blankLogged, blankRow.id);
			const blankNext = reconcilePlan(
				blankUnlogged,
				[],
				[{ ...set("mcp-2", 1, 80), exerciseId: "plain", reps: 5 }],
				lookup,
			);
			expect(findRow(blankNext, blankRow.id)).toMatchObject({
				done: false,
				kg: 60,
				reps: 8,
				rpe: 7,
			});
			expect(rowsOf(blankNext, "plain").map((r) => r.setId ?? null)).toEqual([
				"mcp-2",
				null,
			]);
		});
		it("never fills an unlogged row edited while logged (APP-783)", () => {
			const added = addWarmup(plannedPlan(), "squat", SQUAT);
			const row = findRow(added.plan, added.rowId) as PlanSet;
			const logged = markLogged(added.plan, row.id, "own", 1, SQUAT).plan;
			const corrected = updateRow(logged, row.id, {
				...(findRow(logged, row.id) as PlanSet),
				reps: 8,
				rpe: 7,
			});
			const unlogged = updateRow(corrected, row.id, {
				...(findRow(corrected, row.id) as PlanSet),
				done: false,
				setId: undefined,
				setNumber: undefined,
				loggedPercent: undefined,
			});
			const next = reconcilePlan(
				unlogged,
				[],
				[{ ...set("mcp-1", 1, 50), reps: 5, setType: "warmup" }],
				lookup,
			);
			expect(findRow(next, row.id)).toMatchObject({
				done: false,
				reps: 8,
				rpe: 7,
			});
			expect(
				rowsOf(next, "squat").filter((r) => r.kind === "warmup"),
			).toHaveLength(2);
		});
		it("still fills an untouched row after log and unlog (APP-783)", () => {
			const unlog = (plan: SessionPlan, rowId: string) =>
				updateRow(plan, rowId, {
					...(findRow(plan, rowId) as PlanSet),
					done: false,
					setId: undefined,
					setNumber: undefined,
					loggedPercent: undefined,
				});
			const added = addWarmup(plannedPlan(), "squat", SQUAT);
			const warm = findRow(added.plan, added.rowId) as PlanSet;
			const warmUnlogged = unlog(
				markLogged(added.plan, warm.id, "own-w", 1, SQUAT).plan,
				warm.id,
			);
			const warmNext = reconcilePlan(
				warmUnlogged,
				[],
				[{ ...set("mcp-w", 1, 50), setType: "warmup" }],
				lookup,
			);
			expect(findRow(warmNext, warm.id)).toMatchObject({
				done: true,
				setId: "mcp-w",
			});
			expect(rowsOf(warmNext, "squat")).toHaveLength(4);

			const plan = plannedPlan();
			const planned = firstOpen(plan);
			const plannedUnlogged = unlog(log(plan, planned, "own-p"), planned.id);
			const plannedNext = reconcilePlan(
				plannedUnlogged,
				[],
				[set("mcp-p", 1)],
				lookup,
			);
			expect(links(plannedNext)).toEqual(["mcp-p", null, null]);
		});
		it("keeps no note on a repeated set", () => {
			const plan = plannedPlan();
			const first = rowsOf(plan, "squat")[0] as PlanSet;
			const noted = updateRow(plan, first.id, { ...first, notes: "belt" });
			const repeated = repeatRow(noted, first.id).plan;
			expect(
				rowsOf(repeated, "squat").filter((r) => r.notes === "belt"),
			).toHaveLength(1);
		});
		it("fills one row per set, whatever the set numbers are", () => {
			const plan = plannedPlan();
			const own = log(plan, firstOpen(plan), "own");
			const server = [set("own", 1), set("b", 1), set("c", 7)];
			const next = reconcilePlan(own, [], server, lookup);
			expect(ids(next)).toEqual(ids(plan));
			expect(links(next)).toEqual(["own", "b", "c"]);
			expect(reconcilePlan(next, [], server, lookup)).toBe(next);
		});
		it("appends a row once none is open", () => {
			const plan = plannedPlan({ squat: [{ reps: 5, weight: 95 }] });
			const own = log(plan, firstOpen(plan), "own");
			const next = reconcilePlan(own, [], [set("own", 1), set("b", 2)], lookup);
			expect(links(next)).toEqual(["own", "b"]);
		});
		it.each([
			["a load", { kg: 100 }],
			["reps", { reps: 8 }],
			["an RPE", { rpe: 8 }],
			["a unit", { unit: "lbs" }],
			["a set type", { kind: "failure" }],
			["a failed log", { failed: true }],
		] as [string, Partial<PlanSet>][])(
			"passes over %s entered here",
			(_, change) => {
				const plan = plannedPlan();
				const row = firstOpen(plan);
				const edited = updateRow(plan, row.id, { ...row, ...change });
				const next = reconcilePlan(edited, [], [set("b", 1)], lookup);
				expect(findRow(next, row.id)).toEqual(findRow(edited, row.id));
				expect(links(next)).toEqual([null, "b", null]);
			},
		);
		it("fills a row whose change was put back", () => {
			const plan = plannedPlan();
			const row = firstOpen(plan);
			let next = updateRow(plan, row.id, { ...row, kg: 100 });
			next = updateRow(next, row.id, {
				...(findRow(next, row.id) as PlanSet),
				kg: 95,
			});
			next = reconcilePlan(next, [], [set("b", 1)], lookup);
			expect(links(next)).toEqual(["b", null, null]);
		});
		it("adds a row when every open one holds input", () => {
			const plan = plannedPlan({ squat: [{ reps: 5, weight: 95 }] });
			const row = firstOpen(plan);
			const edited = updateRow(plan, row.id, { ...row, kg: 100 });
			const next = reconcilePlan(edited, [], [set("b", 1)], lookup);
			expect(links(next)).toEqual(["b", null]);
			expect(findRow(next, row.id)).toMatchObject({ kg: 100, done: false });
		});
		it("passes over an in-flight attempt", () => {
			const plan = plannedPlan();
			const row = firstOpen(plan);
			const sending = begin(plan, row);
			const next = reconcilePlan(sending, [], [set("b", 2)], lookup);
			expect(findRow(next, row.id)).toEqual(findRow(sending, row.id));
			expect(links(next)).toEqual([null, "b", null]);
		});
		it.each([
			["other", 60],
			["equal", 95],
		])(
			"never takes another device's set with %s values for an attempt with its number",
			(_, weight) => {
				const plan = plannedPlan();
				const row = firstOpen(plan);
				const sending = begin(plan, row);
				const other = set("b", 1, weight);
				const both = [other, set("own", 1)];
				expect(reconcilePlan(sending, [], [other], lookup)).toBe(sending);
				expect(reconcilePlan(sending, [], both, lookup)).toBe(sending);
				const landed = markLogged(sending, row.id, "own", 1, SQUAT).plan;
				expect(links(reconcilePlan(landed, [], both, lookup))).toEqual([
					"own",
					"b",
					null,
				]);
				const rejected = markFailed(sending, row.id, false);
				expect(links(reconcilePlan(rejected, [], [other], lookup))).toEqual([
					null,
					"b",
					null,
				]);
			},
		);
		it.each([
			["load", { kg: 100 }],
			["reps", { reps: 8 }],
			["unit", { unit: "lbs" }],
		] as [string, Partial<PlanSet>][])(
			"passes over a %s changed before changes were marked",
			(_, change) => {
				const plan = plannedPlan();
				const row = firstOpen(plan);
				const old = {
					...plan,
					sets: {
						squat: rowsOf(plan, "squat").map((item) =>
							item.id === row.id ? { ...item, ...change } : item,
						),
					},
				};
				expect(links(reconcilePlan(old, [], [set("b", 1)], lookup))).toEqual([
					null,
					"b",
					null,
				]);
			},
		);
		it("passes over a change made before a swap", () => {
			const input = addWarmup(plannedPlan(), "squat", SQUAT).plan;
			const [warm, work] = rowsOf(input, "squat") as [PlanSet, PlanSet];
			let plan = updateRow(input, warm.id, { ...warm, reps: 3 });
			plan = updateRow(plan, work.id, { ...work, reps: 8 });
			plan = swapExercise(plan, "squat", "press", lookup("press")).plan;
			const remote = { ...set("b", 1), exerciseId: "press" };
			const warmup = { ...remote, _id: "w", setType: "warmup" as const };
			const next = reconcilePlan(plan, [], [remote, warmup], lookup);
			expect(findRow(next, warm.id)).toEqual(findRow(plan, warm.id));
			expect(findRow(next, work.id)).toEqual(findRow(plan, work.id));
			expect(rowsOf(next, "press").map((r) => r.setId ?? null)).toEqual([
				"w",
				null,
				null,
				"b",
				null,
			]);
			// Swapping back restores the input, and its protection.
			const back = swapExercise(plan, "press", "squat", SQUAT).plan;
			expect(links(reconcilePlan(back, [], [set("b", 1)], lookup))).toEqual([
				null,
				null,
				"b",
				null,
			]);
		});
		it("keeps warm-ups and planned working sets apart", () => {
			const plan = plannedPlan();
			const warm = { ...set("w", 1), setType: "warmup" as const };
			const added = reconcilePlan(plan, [], [warm], lookup);
			expect(links(added)).toEqual(["w", null, null, null]);
			const withWarmup = addWarmup(plan, "squat", SQUAT).plan;
			expect(links(reconcilePlan(withWarmup, [], [warm], lookup))).toEqual([
				"w",
				null,
				null,
				null,
			]);
			expect(
				links(reconcilePlan(withWarmup, [], [set("b", 1)], lookup)),
			).toEqual([null, "b", null, null]);
		});
	});
	describe("a grouped set logged on another device (APP-233)", () => {
		// What the server holds for the sets this device logged.
		const known = (plan: SessionPlan) =>
			allRows(plan)
				.filter((row) => row.setId)
				.map((row) => ({
					_id: row.setId as string,
					exerciseId: row.exerciseId,
					setNumber: row.setNumber as number,
					reps: row.reps,
					weight: row.kg,
					unit: "kg" as const,
					setType: row.kind,
				}));
		const remote = (exerciseId: string, id: string, setNumber: number) => ({
			...set(id, setNumber),
			exerciseId,
		});
		const shape = (plan: SessionPlan, id: string) =>
			plan.groups[id]?.rounds.map((round) =>
				round.items.map(
					(row) =>
						`${row.exerciseId}:${row.setId ?? (row.done ? "?" : "open")}`,
				),
			);
		const grouped = (sets: Parameters<typeof plannedPlan>[0]) => {
			const result = groupWith(plannedPlan(sets), "squat", "curl");
			return { plan: result.plan, id: result.groupId as string };
		};
		const planned = (count: number, weight = 95) =>
			Array.from({ length: count }, () => ({ reps: 5, weight }));

		it("fills the exercise's next open set in the existing round", () => {
			const start = grouped({ squat: planned(3), curl: planned(3, 40) });
			const plan = log(start.plan, firstOpen(start.plan), "sq-1");
			const open = rowsOf(plan, "squat")[1] as PlanSet;
			const next = reconcilePlan(
				plan,
				[],
				[...known(plan), remote("squat", "web-1", 2)],
				lookup,
			);
			expect(shape(next, start.id)).toEqual([
				["squat:sq-1", "curl:open"],
				["squat:web-1", "curl:open"],
				["squat:open", "curl:open"],
			]);
			expect(findRow(next, open.id)).toMatchObject({
				done: true,
				setId: "web-1",
				setNumber: 2,
			});
		});
		it("passes over a set this device is still logging", () => {
			const start = grouped({ squat: planned(3), curl: planned(3, 40) });
			const row = firstOpen(start.plan);
			const plan = updateRow(
				start.plan,
				row.id,
				beginAttempt(start.plan, row.id, "op-1") as PlanSet,
			);
			const next = reconcilePlan(
				plan,
				[],
				[remote("squat", "web-2", 2)],
				lookup,
			);
			expect(findRow(next, row.id)).toMatchObject({ done: false });
			expect(shape(next, start.id)?.[1]).toEqual(["squat:web-2", "curl:open"]);
			expect(next.groups[start.id]?.rounds).toHaveLength(3);
		});
		it("passes over a change made here (APP-688)", () => {
			const start = grouped({ squat: planned(2), curl: planned(2, 40) });
			const row = firstOpen(start.plan);
			const plan = updateRow(start.plan, row.id, { ...row, kg: 100 });
			const next = reconcilePlan(
				plan,
				[],
				[remote("squat", "web-5", 1)],
				lookup,
			);
			expect(shape(next, start.id)).toEqual([
				["squat:open", "curl:open"],
				["squat:web-5", "curl:open"],
			]);
			expect(findRow(next, row.id)).toMatchObject({ kg: 100, done: false });
		});
		it("fills a set that only inherited a load in pounds (APP-688)", () => {
			const start = grouped({ squat: planned(2), curl: planned(2, 40) });
			const row = firstOpen(start.plan);
			let plan = updateRow(
				start.plan,
				row.id,
				withTypedLoad({ ...row, unit: "lbs" }, 225),
			);
			plan = log(plan, findRow(plan, row.id) as PlanSet, "sq-1");
			const open = firstOpen(plan);
			expect(open).toMatchObject({ carried: true, unit: "lbs" });
			const first = { ...remote("squat", "sq-1", 1), weight: 225 };
			const next = reconcilePlan(
				plan,
				[],
				[{ ...first, unit: "lbs" as const }, remote("squat", "web-7", 2)],
				lookup,
			);
			expect(shape(next, start.id)).toEqual([
				["squat:sq-1", "curl:open"],
				["squat:web-7", "curl:open"],
			]);
		});
		it("keeps an AMRAP's open round and score when that set holds a change (APP-688)", () => {
			const start = grouped({ squat: planned(1), curl: planned(1, 40) });
			let plan = setGroupMode(start.plan, start.id, "amrap").plan;
			const row = firstOpen(plan);
			plan = updateRow(plan, row.id, { ...row, kg: 100 });
			const next = reconcilePlan(
				plan,
				[],
				[remote("squat", "web-6", 1)],
				lookup,
			);
			expect(shape(next, start.id)).toEqual([
				["squat:web-6"],
				["squat:open", "curl:open"],
			]);
			for (const scored of [next, closeGroup(next, start.id)])
				expect(
					amrapScore(groupOfExercise(scored, "squat") as SetGroup),
				).toEqual({ rounds: 0, sets: 1 });
		});
		it("joins a round that lacks the exercise when none is open", () => {
			let plan = plannedPlan({ squat: planned(2), curl: planned(1, 40) });
			plan = log(plan, firstOpen(plan, "curl"), "cu-1");
			const result = groupWith(plan, "squat", "curl");
			const id = result.groupId as string;
			plan = log(result.plan, firstOpen(result.plan), "sq-1");
			plan = log(plan, firstOpen(plan), "sq-2");
			const next = reconcilePlan(
				plan,
				[],
				[...known(plan), remote("curl", "web-3", 2)],
				lookup,
			);
			expect(shape(next, id)).toEqual([
				["squat:sq-1", "curl:cu-1"],
				["squat:sq-2", "curl:web-3"],
			]);
		});
		it("adds a round only when every round already has the exercise logged", () => {
			const start = grouped({ squat: planned(1), curl: planned(1, 40) });
			let plan = log(start.plan, firstOpen(start.plan), "sq-1");
			plan = log(plan, firstOpen(plan, "curl"), "cu-1");
			const next = reconcilePlan(
				plan,
				[],
				[...known(plan), remote("squat", "web-4", 2)],
				lookup,
			);
			expect(shape(next, start.id)).toEqual([
				["squat:sq-1", "curl:cu-1"],
				["squat:web-4"],
			]);
		});
		it("keeps a set this device logged in its own round", () => {
			const start = grouped({ squat: planned(2), curl: planned(2, 40) });
			const plan = log(start.plan, firstOpen(start.plan), "sq-1");
			const next = reconcilePlan(plan, [], known(plan), lookup);
			expect(next).toBe(plan);
			expect(next.groups[start.id]?.rounds).toHaveLength(2);
		});
	});
});

describe("history prefill", () => {
	it("leaves a set with a send or a failure at what was entered", () => {
		const facts = { ...SQUAT, last: { kg: 80, reps: 5 } };
		const seeded = plannedPlan({
			squat: [
				{ reps: 5, weight: 0 },
				{ reps: 5, weight: 0 },
				{ reps: 5, weight: 0 },
			],
		});
		const [sent, failed, open] = rowsOf(seeded, "squat") as [
			PlanSet,
			PlanSet,
			PlanSet,
		];
		const zero = mapZero(seeded);
		let plan = updateRow(
			zero,
			sent.id,
			beginAttempt(zero, sent.id, "op") as PlanSet,
		);
		plan = markFailed(plan, failed.id, false);
		const next = fillFromLast(plan, "squat", facts);
		expect(findRow(next, sent.id)?.kg).toBe(0);
		expect(findRow(next, failed.id)?.kg).toBe(0);
		expect(findRow(next, open.id)?.kg).toBe(80);
	});
});

describe("undo and removal", () => {
	it("restores a logged row", () => {
		const plan = plannedPlan();
		const row = firstOpen(plan);
		const sent = updateRow(
			plan,
			row.id,
			beginAttempt(plan, row.id, "op") as PlanSet,
		);
		const result = markLogged(sent, row.id, "s", 1, SQUAT);
		const back = restoreRows(result.plan, [row]);
		expect(findRow(back, row.id)).toEqual(row);
	});
	it("keeps a later clock round with an unresolved send through an undo", () => {
		const planned = [{ reps: 5, weight: 95 }];
		const grouped = groupWith(
			plannedPlan({ squat: planned, bench: planned }),
			"squat",
			"bench",
		);
		const id = grouped.groupId as string;
		let plan = startClock(
			setGroupMode(grouped.plan, id, "amrap").plan,
			id,
			0,
		).plan;
		const first = plan.groups[id]?.rounds[0]?.items ?? [];
		for (const item of first) plan = log(plan, item);
		const next = plan.groups[id]?.rounds[1]?.items[0] as PlanSet;
		plan = updateRow(
			plan,
			next.id,
			beginAttempt(plan, next.id, "op-2") as PlanSet,
		);
		const back = restoreRows(plan, [first[0] as PlanSet]);
		expect(findRow(back, next.id)?.attempt?.operationId).toBe("op-2");
	});
	it("leaves a carried row alone once it has its own send or result", () => {
		const planned = [
			{ reps: 5, weight: 95 },
			{ reps: 5, weight: 95 },
			{ reps: 5, weight: 95 },
		];
		const grouped = groupWith(
			plannedPlan({ squat: planned, bench: planned }),
			"squat",
			"bench",
		);
		const rounds = grouped.plan.groups[grouped.groupId as string]?.rounds ?? [];
		const [first, second, third] = rounds.map(
			(round) => round.items[0] as PlanSet,
		) as [PlanSet, PlanSet, PlanSet];
		const heavier = updateRow(grouped.plan, first.id, {
			...first,
			kg: first.kg + 10,
		});
		const logged = markLogged(heavier, first.id, "s-1", 1, SQUAT);
		expect(logged.prior).toHaveLength(3);
		let plan = updateRow(
			logged.plan,
			second.id,
			beginAttempt(logged.plan, second.id, "op-2") as PlanSet,
		);
		plan = restoreRows(plan, logged.prior);
		expect(findRow(plan, first.id)?.done).toBeFalsy();
		expect(findRow(plan, second.id)?.attempt?.operationId).toBe("op-2");
		expect(findRow(plan, second.id)?.kg).toBe(first.kg + 10);
		expect(findRow(plan, third.id)?.kg).toBe(third.kg);
	});
	it("leaves a carried row alone once it was edited or carried on", () => {
		const planned = [
			{ reps: 5, weight: 95 },
			{ reps: 5, weight: 95 },
			{ reps: 5, weight: 95 },
			{ reps: 5, weight: 95 },
		];
		const grouped = groupWith(
			plannedPlan({ squat: planned, bench: planned }),
			"squat",
			"bench",
		);
		const rounds = grouped.plan.groups[grouped.groupId as string]?.rounds ?? [];
		const [first, second, third, fourth] = rounds.map(
			(round) => round.items[0] as PlanSet,
		) as [PlanSet, PlanSet, PlanSet, PlanSet];
		const logged = markLogged(
			updateRow(grouped.plan, first.id, { ...first, kg: first.kg + 10 }),
			first.id,
			"s-1",
			1,
			SQUAT,
		);
		const carried = findRow(logged.plan, second.id) as PlanSet;
		const heavier = findRow(logged.plan, third.id) as PlanSet;
		let plan = updateRow(logged.plan, second.id, { ...carried, reps: 3 });
		plan = updateRow(plan, third.id, { ...heavier, kg: heavier.kg + 5 });
		plan = restoreRows(plan, logged.prior);
		expect(findRow(plan, second.id)).toMatchObject({
			reps: 3,
			kg: first.kg + 10,
		});
		expect(findRow(plan, third.id)?.kg).toBe(first.kg + 15);
		expect(findRow(plan, fourth.id)?.kg).toBe(fourth.kg);
		expect(findRow(plan, fourth.id)?.carried).toBeFalsy();
	});
	it("returns set ids to delete when removing an exercise", () => {
		let plan = plannedPlan();
		plan = log(plan, firstOpen(plan), "x");
		expect(removeExercise(plan, "squat").setIds).toEqual(["x"]);
	});
	it("refuses removing from a running group", () => {
		const grouped = groupWith(
			plannedPlan({
				squat: [{ reps: 5, weight: 95 }],
				curl: [{ reps: 12, weight: 40 }],
			}),
			"squat",
			"curl",
		);
		const id = grouped.groupId as string;
		let plan = setGroupMode(grouped.plan, id, "amrap").plan;
		plan = startClock(plan, id, 0).plan;
		expect(removeExercise(plan, "squat").refused).toBe(true);
	});
});

describe("recap", () => {
	it("excludes warm-ups from volume and reports records", () => {
		let plan = plannedPlan({ squat: [{ reps: 1, weight: 125 }] });
		plan = addWarmup(plan, "squat", SQUAT).plan;
		for (const row of rowsOf(plan, "squat")) plan = log(plan, row);
		const recap = recapOf(plan, lookup);
		// Working sets only, as the header and the strip count (APP-624).
		expect(recap.sets).toBe(1);
		expect(recap.exercises[0]?.sets).toBe(1);
		expect(recap.volume).toBe(125);
		expect(recap.exercises[0]).toMatchObject({
			tag: "newMeasured",
			was: 120,
			best: { value: 125, measured: true },
		});
		expect(recap.heroes).toHaveLength(1);
	});
	it("counts a heavy warm-up single as a new measured 1RM, as the server does", () => {
		let plan = plannedPlan();
		const warm = addWarmup(plan, "squat", SQUAT);
		plan = warm.plan;
		const row = findRow(plan, warm.rowId) as PlanSet;
		const heavy = { ...row, kg: 200, reps: 1 };
		plan = updateRow(plan, row.id, heavy);
		plan = log(plan, heavy);
		expect(recapOf(plan, lookup).exercises[0]).toMatchObject({
			tag: "newMeasured",
			best: { value: 200, measured: true },
		});
	});
});

describe("set counts (APP-624)", () => {
	it("count working sets everywhere: header, Finish and recap", () => {
		let plan = plannedPlan({ squat: [{ reps: 5, weight: 100 }] });
		plan = addWarmup(plan, "squat", SQUAT).plan;
		const [warm, work] = [...rowsOf(plan, "squat")].sort(
			(a, b) => Number(b.kind === "warmup") - Number(a.kind === "warmup"),
		) as [PlanSet, PlanSet];
		plan = log(plan, warm);
		expect(loggedCount(plan)).toBe(1);
		expect(workedCount(plan)).toBe(0);
		// An unlogged warm-up is not a set left to do.
		expect(openCount(plan)).toBe(1);
		plan = log(plan, work);
		expect(loggedCount(plan)).toBe(2);
		expect(workedCount(plan)).toBe(1);
		expect(openCount(plan)).toBe(0);
	});
	it("does not count an unlogged warm-up as open", () => {
		const plan = addWarmup(
			plannedPlan({ squat: [{ reps: 5, weight: 100 }] }),
			"squat",
			SQUAT,
		).plan;
		expect(openCount(plan)).toBe(1);
	});
});

describe("chipPercentOf", () => {
	const ref = { value: 99 };
	it("keeps the planned percentage while the weight prices it", () => {
		expect(chipPercentOf({ kg: 82.5 }, 83, ref, false)).toBe(83);
	});
	it("falls back to the weight's share of the 1RM, so 83% lights a chip", () => {
		expect(chipPercentOf({ kg: 82.5 }, null, ref, false)).toBe(83.3);
		expect(chipPercentOf({ kg: 60 }, null, { value: 60 }, false)).toBe(100);
	});
	it("shows none without a reference, a load, or on bodyweight", () => {
		expect(chipPercentOf({ kg: 80 }, null, null, false)).toBeNull();
		expect(chipPercentOf({ kg: 0 }, null, ref, false)).toBeNull();
		expect(chipPercentOf({ kg: 10 }, null, ref, true)).toBeNull();
	});
});

describe("targets", () => {
	it("recognises a set still at its target, either unit", () => {
		const row = applyPercent(
			firstOpen(plannedPlan()),
			80,
			{ value: 120 },
			SQUAT,
		);
		expect(targetPercent(row, { value: 120 }, 2.5)).toBe(80);
		expect(targetPercent({ ...row, kg: 100 }, { value: 120 }, 2.5)).toBeNull();
		const lbs = applyPercent(
			switchUnit(row, "lbs", SQUAT),
			80,
			{ value: 120 },
			SQUAT,
		);
		expect(targetPercent(lbs, { value: 120 }, 2.5)).toBe(80);
	});
});

describe("randomised action sequences", () => {
	function rng(seed: number) {
		let state = seed;
		return () => {
			state = (state * 1664525 + 1013904223) % 4294967296;
			return state / 4294967296;
		};
	}
	const IDS = ["squat", "curl", "plain", "pullup", "press", "row"];
	function check(plan: SessionPlan, loggedIds: Set<string>) {
		for (const row of allRows(plan)) {
			expect(Number.isFinite(row.kg)).toBe(true);
			expect(Number.isFinite(row.reps)).toBe(true);
			expect(row.kg).toBeGreaterThanOrEqual(0);
			if (row.setId) expect(loggedIds.has(row.setId)).toBe(true);
			if (row.done) expect(row.setId).toBeDefined();
		}
		const solo = plan.order.flatMap((entry) =>
			entry.kind === "exercise" ? [entry.exerciseId] : [],
		);
		expect(new Set(solo).size).toBe(solo.length);
		for (const group of Object.values(plan.groups)) {
			for (const round of group.rounds)
				for (const row of round.items) {
					expect(plan.sets[row.exerciseId]?.length ?? 0).toBe(0);
					expect(solo).not.toContain(row.exerciseId);
				}
		}
		for (const id of Object.keys(plan.sets))
			if ((plan.sets[id]?.length ?? 0) > 0) expect(solo).toContain(id);
	}
	it.each(Array.from({ length: 40 }, (_, index) => index + 1))(
		"keeps invariants, seed %i",
		(seed) => {
			const random = rng(seed);
			const pick = <T>(items: readonly T[]) =>
				items[Math.floor(random() * items.length)] as T;
			let plan = plannedPlan();
			let now = 0;
			const loggedIds = new Set<string>();
			for (let step = 0; step < 120; step += 1) {
				now += 5000;
				const id = pick(IDS);
				const f = lookup(id);
				const rows = allRows(plan);
				const row = rows.length ? pick(rows) : undefined;
				const group = pick(
					Object.values(plan.groups).concat([undefined as never]),
				);
				switch (Math.floor(random() * 20)) {
					case 0:
						plan = addExerciseToPlan(plan, id, f).plan;
						break;
					case 1:
						if (
							plan.sets[id] &&
							plan.order.some(
								(e) => e.kind === "exercise" && e.exerciseId === id,
							)
						)
							plan = addSet(plan, id, f).plan;
						break;
					case 2:
						if (
							plan.sets[id] &&
							plan.order.some(
								(e) => e.kind === "exercise" && e.exerciseId === id,
							)
						)
							plan = addWarmup(plan, id, f).plan;
						break;
					case 3:
						if (row) plan = repeatRow(plan, row.id).plan;
						break;
					case 4:
						if (row && !row.setId) plan = removeRow(plan, row.id);
						break;
					case 5:
						if (row && !row.done) {
							const load =
								random() < 0.5 ? 20 + Math.floor(random() * 40) * 2.5 : 137;
							plan = updateRow(plan, row.id, withTypedLoad(row, load));
						}
						break;
					case 6:
						if (row && !row.done) {
							const original = row.kg;
							const flipped = switchUnit(
								row,
								row.unit === "kg" ? "lbs" : "kg",
								lookup(row.exerciseId),
							);
							if (!row.lbStep) expect(flipped.kg).toBe(original);
							plan = updateRow(plan, row.id, flipped);
						}
						break;
					case 7:
					case 8:
					case 9:
						if (
							row &&
							!row.done &&
							!row.attempt &&
							isValidRow(row, lookup(row.exerciseId))
						) {
							const inAmrapIdle = (() => {
								const home = Object.values(plan.groups).find((g) =>
									g.rounds.some((r) => r.items.some((i) => i.id === row.id)),
								);
								return home?.mode === "amrap" && home.state === "idle";
							})();
							if (inAmrapIdle) break;
							const setId = `srv-${seed}-${step}`;
							const attempted = beginAttempt(plan, row.id, setId) as PlanSet;
							const sent = updateRow(plan, row.id, attempted);
							loggedIds.add(setId);
							plan = markLogged(
								sent,
								row.id,
								setId,
								attempted.attempt?.setNumber as number,
								lookup(row.exerciseId),
							).plan;
						}
						break;
					case 10:
						plan = setManual(plan, id, 50 + Math.floor(random() * 100), f).plan;
						break;
					case 11:
						plan = clearManual(plan, id, f).plan;
						break;
					case 12: {
						const from = pick(sessionExercises(plan).concat(id));
						if (sessionExercises(plan).includes(from))
							plan = swapExercise(plan, from, id, f).plan;
						break;
					}
					case 13: {
						const solo = plan.order.flatMap((e) =>
							e.kind === "exercise" ? [e.exerciseId] : [],
						);
						if (solo.length >= 2) {
							const result = groupWith(
								plan,
								solo[0] as string,
								solo[1] as string,
							);
							plan = result.plan;
						}
						break;
					}
					case 14:
						if (
							group &&
							plan.sets[id] &&
							plan.order.some(
								(e) => e.kind === "exercise" && e.exerciseId === id,
							)
						)
							plan = addToGroup(plan, group.id, id).plan;
						break;
					case 15:
						if (group)
							plan = takeOutOfGroup(
								plan,
								pick(sessionExercises(plan).concat(id)),
							).plan;
						break;
					case 16:
						if (group) plan = dissolveGroup(plan, group.id).plan;
						break;
					case 17:
						if (group) {
							plan = setGroupMode(
								plan,
								group.id,
								random() < 0.5 ? "amrap" : "rounds",
							).plan;
							plan = setGroupRounds(
								plan,
								group.id,
								random() < 0.5 ? 1 : -1,
							).plan;
						}
						break;
					case 18:
						if (group) {
							plan = startClock(plan, group.id, now).plan;
							if (random() < 0.3) plan = stopClock(plan, group.id, now);
							if (random() < 0.2) plan = closeGroup(plan, group.id);
							plan = tickClocks(plan, now);
						}
						break;
					default: {
						const entry = plan.order[0];
						if (entry) plan = moveEntry(plan, entry, 1);
						if (random() < 0.15) {
							const result = removeExercise(plan, id);
							plan = result.plan;
						}
					}
				}
				check(plan, loggedIds);
				const stable = nextSetNumber(plan, id);
				expect(Number.isInteger(stable)).toBe(true);
			}
			expect(Number.isFinite(recapOf(plan, lookup).volume)).toBe(true);
		},
	);
});

describe("addSetTemplate", () => {
	it("copies the last work set, not a warm-up that happens to be last", () => {
		const work = { id: "work", kind: "working", kg: 60, reps: 5 };
		const warmup = { id: "warm", kind: "warmup", kg: 30, reps: 5 };
		expect(
			addSetTemplate([work, warmup] as unknown as Parameters<
				typeof addSetTemplate
			>[0])?.id,
		).toBe("work");
	});
	it("falls back to a warm-up when nothing else exists", () => {
		const warmup = { id: "warm", kind: "warmup", kg: 30, reps: 5 };
		expect(
			addSetTemplate([warmup] as unknown as Parameters<
				typeof addSetTemplate
			>[0])?.id,
		).toBe("warm");
	});
});

describe("next-load suggestions (APP-1223)", () => {
	const hit = (weight: number, unit: "kg" | "lbs" = "kg") =>
		suggestNextLoad({
			last: {
				sets: [1, 2, 3].map(() => ({
					weight,
					unit,
					reps: 5,
					setType: "working" as const,
				})),
				targetReps: [5, 5, 5],
			},
			timed: false,
			bodyweight: false,
			stepKg: 2.5,
		}) as NextLoadSuggestion;

	it("offers each untouched planned set the suggestion, with its change from the plan", () => {
		const plan = plannedPlan();
		const row = firstOpen(plan);
		expect(suggestionFor(plan, row, hit(95), SQUAT)).toEqual({
			kg: 97.5,
			reps: 5,
			load: 2.5,
			count: 0,
		});
		expect(suggestionFor(plan, row, null, SQUAT)).toBeNull();
		// Already planned at the suggestion: nothing to offer.
		expect(suggestionFor(plan, row, hit(92.5), SQUAT)).toBeNull();
	});

	it("takes the suggested load as it is, without rounding it to the set's step", () => {
		const at = (
			weight: number,
			unit: "kg" | "lbs",
			planned: number,
			reps = 5,
		) => {
			const plan = plannedPlan({ squat: [{ reps: 5, weight: planned }] });
			const suggestion = suggestNextLoad({
				last: {
					sets: [{ weight, unit, reps, setType: "working" }],
					targetReps: [5],
				},
				timed: false,
				bodyweight: false,
				stepKg: 5,
			});
			return suggestionFor(plan, firstOpen(plan), suggestion, SQUAT);
		};
		// 115 lb, not the 50 kg (110 lb) a 5 kg step would make of it.
		expect(at(110, "lbs", 110 * 0.45359237)?.kg).toBeCloseTo(52.16, 2);
		// A miss holds 62 kg, also off the step.
		expect(at(62, "kg", 62, 3)).toBeNull();
		expect(at(62, "kg", 60, 3)).toMatchObject({ kg: 62, load: 2, count: 0 });
		// 110 lb against a 50 kg plan is the same load in the other unit.
		expect(at(110, "lbs", 50, 3)).toBeNull();
	});

	it("protects a chosen percentage even when it matches the inferred chip", () => {
		const plan = plannedPlan({ squat: [{ weight: 90, reps: 5 }] });
		const row = firstOpen(plan);
		expect(row.percent).toBe(75);
		expect(suggestionFor(plan, row, hit(90), SQUAT)?.kg).toBe(92.5);
		const chosen = updateRow(
			plan,
			row.id,
			applyPercent(row, 75, { value: 120 }, SQUAT),
		);
		expect(suggestionFor(chosen, firstOpen(chosen), hit(90), SQUAT)).toBeNull();
		expect(acceptSuggestions(chosen, "squat", hit(90), SQUAT)).toBe(chosen);
	});

	it("leaves a set planned as %1RM alone, also one planned outside the app", () => {
		const planned = { reps: 5, weight: 90, unit: "kg" as const };
		const plan = seedPlan(
			[
				{
					exerciseId: "squat",
					plannedSets: [
						{ ...planned, percentOfOneRepMax: 75 },
						{ ...planned, percentOfOneRepMax: null },
					],
				},
			],
			[],
			lookup,
		);
		const [byPercent, byLoad] = rowsOf(plan, "squat") as [PlanSet, PlanSet];
		expect(byPercent.percent).toBe(75);
		expect(suggestionFor(plan, byPercent, hit(90), SQUAT)).toBeNull();
		expect(suggestionFor(plan, byLoad, hit(90), SQUAT)?.kg).toBe(92.5);
		expect(
			rowsOf(acceptSuggestions(plan, "squat", hit(90), SQUAT), "squat").map(
				(row) => row.kg,
			),
		).toEqual([90, 92.5]);
	});

	it("leaves a plan alone that doesn't say it was planned by load", () => {
		// Stored before percentages were kept: 90 kg may be 75% of the 1RM.
		const plan = seedPlan(
			[
				{
					exerciseId: "squat",
					plannedSets: [{ reps: 5, weight: 90, unit: "kg" }],
				},
			],
			[],
			lookup,
		);
		expect(suggestionFor(plan, firstOpen(plan), hit(90), SQUAT)).toBeNull();
		expect(acceptSuggestions(plan, "squat", hit(90), SQUAT)).toBe(plan);
	});

	it("leaves a grouped set alone once it took over an earlier round's load", () => {
		const sets = [1, 2, 3].map(() => ({ reps: 5, weight: 60 }));
		let plan = groupWith(
			plannedPlan({ squat: sets, curl: sets }),
			"squat",
			"curl",
		).plan;
		const open = () => rowsOf(plan, "squat").filter((row) => !row.done);
		expect(
			open().map((row) => suggestionFor(plan, row, hit(60), SQUAT)?.kg),
		).toEqual([62.5, 62.5, 62.5]);
		const first = open()[0] as PlanSet;
		plan = updateRow(plan, first.id, { ...first, kg: 70 });
		plan = log(plan, findRow(plan, first.id) as PlanSet);
		expect(open().map((row) => [row.kg, row.carried])).toEqual([
			[70, true],
			[70, true],
		]);
		for (const row of open())
			expect(suggestionFor(plan, row, hit(60), SQUAT)).toBeNull();
		expect(acceptSuggestions(plan, "squat", hit(60), SQUAT)).toBe(plan);
	});

	it("offers nothing that could not be logged", () => {
		const offer = (
			weight: number,
			reps: number,
			input: { timed: boolean; bodyweight: boolean },
			exercise: ExerciseFacts,
			missed = false,
		) => {
			const plan = plannedPlan({ squat: [{ reps, weight }] });
			const session = {
				sets: [
					{
						weight,
						unit: "kg" as const,
						reps: missed ? reps - 1 : reps,
						setType: "working" as const,
					},
				],
				targetReps: [reps],
			};
			const suggestion = suggestNextLoad({
				last: session,
				before: missed ? session : null,
				stepKg: 2.5,
				...input,
			}) as NextLoadSuggestion;
			return suggestionFor(plan, firstOpen(plan), suggestion, exercise);
		};
		const hold = { timed: true, bodyweight: true };
		const plank = facts({ bodyweight: true, timed: true });
		expect(offer(0, 995, hold, plank)?.reps).toBe(1000);
		expect(offer(0, 1000, hold, plank)).toBeNull();
		const lift = { timed: false, bodyweight: false };
		expect(offer(1997.5, 5, lift, SQUAT)?.kg).toBe(2000);
		expect(offer(2000, 5, lift, SQUAT)).toBeNull();
		// A reset that leaves no load is no set on a barbell.
		expect(offer(2.5, 5, lift, SQUAT, true)).toBeNull();
	});

	it("sends the planned reps of every set from a plan, accepted or not", () => {
		const row = firstOpen(plannedPlan());
		expect(payloadFor({ ...row, reps: 3, kind: "drop" }, 1)).toMatchObject({
			reps: 3,
			setType: "drop",
			plannedReps: row.plan?.reps,
		});
		const { plan: _plan, ...free } = row;
		expect(payloadFor(free, 1)).not.toHaveProperty("plannedReps");
		const accepted = acceptSuggestion(row, {
			kg: 95,
			reps: 8,
			load: 0,
			count: 3,
		});
		expect(payloadFor({ ...accepted, reps: 6 }, 1)).toMatchObject({
			reps: 6,
			plannedReps: 8,
		});
	});

	it("leaves logged, free, edited, warm-up and percentage-priced sets alone", () => {
		let plan = plannedPlan();
		const [first, second, third] = rowsOf(plan, "squat") as [
			PlanSet,
			PlanSet,
			PlanSet,
		];
		plan = log(plan, first);
		plan = updateRow(plan, second.id, { ...second, kg: 100 });
		plan = updateRow(
			plan,
			third.id,
			applyPercent(third, 85, { value: 120 }, SQUAT),
		);
		for (const row of rowsOf(plan, "squat"))
			expect(suggestionFor(plan, row, hit(95), SQUAT)).toBeNull();
		const warm = addWarmup(plannedPlan(), "squat", SQUAT);
		const warmRow = rowsOf(warm.plan, "squat").find(
			(row) => row.kind === "warmup",
		) as PlanSet;
		expect(suggestionFor(warm.plan, warmRow, hit(95), SQUAT)).toBeNull();
		const free = addSet(emptyPlan(), "plain", PLAIN);
		const freeRow = findRow(free.plan, free.rowId) as PlanSet;
		expect(suggestionFor(free.plan, freeRow, hit(95), PLAIN)).toBeNull();
	});

	it("accepts into the Planned Set: the plan moves, so the set stays on plan", () => {
		const plan = plannedPlan();
		const row = firstOpen(plan);
		const next = suggestionFor(plan, row, hit(95), SQUAT);
		if (!next) throw new Error("expected a suggestion");
		const accepted = acceptSuggestion(row, next);
		expect(accepted).toMatchObject({
			kg: 97.5,
			reps: 5,
			percent: null,
			plan: { kg: 97.5, reps: 5, percent: null, byLoad: true, accepted: true },
		});
		const after = updateRow(plan, row.id, accepted);
		expect(findRow(after, row.id)?.edited).toBeUndefined();
		expect(suggestionFor(after, firstOpen(after), hit(95), SQUAT)).toBeNull();
	});

	it("accepts for every open planned set of the exercise in one tap", () => {
		let plan = plannedPlan({
			squat: [
				{ reps: 5, weight: 95 },
				{ reps: 5, weight: 95 },
				{ reps: 5, weight: 95 },
			],
			curl: [{ reps: 10, weight: 20 }],
		});
		plan = log(plan, firstOpen(plan));
		const after = acceptSuggestions(plan, "squat", hit(95), SQUAT);
		expect(rowsOf(after, "squat").map((row) => [row.done, row.kg])).toEqual([
			[true, 95],
			[false, 97.5],
			[false, 97.5],
		]);
		expect(rowsOf(after, "curl")).toEqual(rowsOf(plan, "curl"));
		expect(acceptSuggestions(after, "squat", hit(95), SQUAT)).toBe(after);
	});
});

describe("planned sets that arrive for an open exercise", () => {
	const target = (reps: number, weight: number) => ({
		reps,
		weight,
		unit: "kg" as const,
	});
	const planned = (plannedSets: ReturnType<typeof target>[]) => [
		{ exerciseId: "squat", plannedSets },
	];
	const shown = (plan: SessionPlan) =>
		rowsOf(plan, "squat").map((row) => [row.reps, row.kg, row.done]);
	it("take over an exercise added without a plan", () => {
		const plan = seedPlan(planned([]), [], lookup);
		const next = reconcilePlan(
			plan,
			planned([target(5, 100), target(5, 100)]),
			[],
			lookup,
		);
		expect(shown(next)).toEqual([
			[5, 100, false],
			[5, 100, false],
		]);
		expect(
			reconcilePlan(
				next,
				planned([target(5, 100), target(5, 100)]),
				[],
				lookup,
			),
		).toBe(next);
	});
	it("replace an earlier plan the device left untouched", () => {
		const plan = seedPlan(planned([target(5, 100)]), [], lookup);
		const next = reconcilePlan(
			plan,
			planned([target(3, 110), target(3, 110)]),
			[],
			lookup,
		);
		expect(shown(next)).toEqual([
			[3, 110, false],
			[3, 110, false],
		]);
	});
	it("leave the plan alone once a set is logged", () => {
		const plan = seedPlan(
			planned([target(5, 100), target(5, 100)]),
			[],
			lookup,
		);
		const logged = log(plan, firstOpen(plan), "a");
		const server = [
			{
				_id: "a",
				exerciseId: "squat",
				setNumber: 1,
				reps: 5,
				weight: 100,
				unit: "kg" as const,
				setType: "working" as const,
			},
		];
		const next = reconcilePlan(
			logged,
			planned([target(3, 110)]),
			server,
			lookup,
			new Set(["a"]),
		);
		expect(shown(next)).toEqual([
			[5, 100, true],
			[5, 100, false],
		]);
	});
	it("leave the plan alone once a row has input from this device", () => {
		const plan = seedPlan(planned([target(5, 100)]), [], lookup);
		const row = firstOpen(plan);
		const edited = updateRow(plan, row.id, { ...row, reps: 8, edited: true });
		const next = reconcilePlan(edited, planned([target(3, 110)]), [], lookup);
		expect(shown(next)).toEqual([[8, 100, false]]);
		// The new targets count as seen, so a later edit is never overwritten.
		expect(reconcilePlan(next, planned([target(3, 110)]), [], lookup)).toBe(
			next,
		);
	});
	it("leave the plan alone once a suggestion was accepted here", () => {
		const plan = seedPlan(planned([target(5, 100)]), [], lookup);
		const row = firstOpen(plan);
		const accepted = updateRow(
			plan,
			row.id,
			acceptSuggestion(row, { kg: 102.5, reps: 5, load: 0, count: 1 }),
		);
		const next = reconcilePlan(accepted, planned([target(3, 110)]), [], lookup);
		expect(shown(next)).toEqual([[5, 102.5, false]]);
	});
	it("leave the plan alone once a percentage was chosen here", () => {
		const plan = seedPlan(planned([target(5, 100)]), [], lookup);
		const row = firstOpen(plan);
		const chosen = updateRow(plan, row.id, { ...row, percentChosen: true });
		const next = reconcilePlan(chosen, planned([target(3, 110)]), [], lookup);
		expect(shown(next)).toEqual([[5, 100, false]]);
	});
	it("take over an exercise added on this device", () => {
		const added = addExerciseToPlan(emptyPlan(), "squat", SQUAT).plan;
		const next = reconcilePlan(added, planned([target(5, 100)]), [], lookup);
		expect(shown(next)).toEqual([[5, 100, false]]);
	});
	it("keep what was typed into the set an exercise was added with", () => {
		const added = addExerciseToPlan(emptyPlan(), "squat", SQUAT).plan;
		const row = rowsOf(added, "squat")[0] as PlanSet;
		const typed = updateRow(added, row.id, { ...row, kg: 60, reps: 5 });
		const next = reconcilePlan(typed, planned([target(5, 100)]), [], lookup);
		expect(shown(next)).toEqual([[5, 60, false]]);
	});
	describe("when history answers after the exercise was added", () => {
		const withLast = { ...SQUAT, last: { kg: 80, reps: 6 } } as ExerciseFacts;
		const addedThenFilled = () =>
			fillFromLast(
				addExerciseToPlan(emptyPlan(), "squat", SQUAT).plan,
				"squat",
				withLast,
			);
		it("take over the set filled from history", () => {
			const filled = addedThenFilled();
			expect(shown(filled)).toEqual([[6, 80, false]]);
			const next = reconcilePlan(filled, planned([target(5, 100)]), [], lookup);
			expect(shown(next)).toEqual([[5, 100, false]]);
		});
		it("keep what was typed into the filled set", () => {
			const filled = addedThenFilled();
			const row = rowsOf(filled, "squat")[0] as PlanSet;
			const typed = updateRow(filled, row.id, { ...row, reps: 8 });
			const next = reconcilePlan(typed, planned([target(5, 100)]), [], lookup);
			expect(shown(next)).toEqual([[8, 80, false]]);
		});
		it("keep reps typed before history answered", () => {
			const added = addExerciseToPlan(emptyPlan(), "squat", SQUAT).plan;
			const row = rowsOf(added, "squat")[0] as PlanSet;
			const typed = updateRow(added, row.id, { ...row, reps: 8 });
			const filled = fillFromLast(typed, "squat", withLast);
			const next = reconcilePlan(filled, planned([target(5, 100)]), [], lookup);
			expect(shown(next)).toEqual([[8, 80, false]]);
		});
	});
	it("leave the plan alone once a set was added here", () => {
		const plan = seedPlan(planned([target(5, 100)]), [], lookup);
		const warm = addWarmup(plan, "squat", SQUAT).plan;
		const repeated = repeatRow(plan, firstOpen(plan).id).plan;
		for (const local of [warm, repeated])
			expect(
				rowsOf(
					reconcilePlan(local, planned([target(3, 110)]), [], lookup),
					"squat",
				),
			).toHaveLength(2);
	});
	it("leave the plan alone once a planned set was deleted here", () => {
		const plan = seedPlan(
			planned([target(5, 100), target(5, 100)]),
			[],
			lookup,
		);
		const [first, second] = rowsOf(plan, "squat") as [PlanSet, PlanSet];
		const one = removeRow(plan, first.id);
		const none = removeRow(one, second.id);
		expect(
			shown(reconcilePlan(one, planned([target(3, 110)]), [], lookup)),
		).toEqual([[5, 100, false]]);
		expect(
			shown(reconcilePlan(none, planned([target(3, 110)]), [], lookup)),
		).toEqual([]);
	});
	it("keep the device's plan when the server plan is unchanged", () => {
		const plan = seedPlan(planned([target(5, 100)]), [], lookup);
		expect(reconcilePlan(plan, planned([target(5, 100)]), [], lookup)).toBe(
			plan,
		);
	});
	it("leave an exercise removed on this device out", () => {
		const plan = seedPlan(planned([]), [], lookup);
		const removed = { ...plan, order: [], sets: {}, removed: ["squat"] };
		const next = reconcilePlan(removed, planned([target(5, 100)]), [], lookup);
		expect(next.order).toEqual([]);
		expect(next.sets.squat).toBeUndefined();
	});
});

describe("pound plans (APP-884)", () => {
	const SQUAT_LB = 135;
	const pounds = (weight: number, reps = 5) =>
		seedPlan(
			[
				{
					exerciseId: "squat",
					plannedSets: [1, 2].map(() => ({
						reps,
						weight,
						unit: "lbs" as const,
						percentOfOneRepMax: null,
					})),
				},
			],
			[],
			lookup,
		);
	const lbSet = (id: string, setNumber: number, weight = SQUAT_LB) => ({
		_id: id,
		exerciseId: "squat",
		setNumber,
		reps: 5,
		weight,
		unit: "lbs" as const,
		plannedReps: 5,
		setType: "working" as const,
	});
	const lbHit = suggestNextLoad({
		last: {
			sets: [1, 2].map(() => ({
				weight: SQUAT_LB,
				unit: "lbs" as const,
				reps: 5,
				setType: "working" as const,
			})),
			targetReps: [5, 5],
		},
		timed: false,
		bodyweight: false,
		stepKg: 2.5,
	}) as NextLoadSuggestion;

	it("logs what a load filled from last time shows, not a pound value typed for none", () => {
		const facts = { ...SQUAT, last: { kg: 61.23, reps: 5 } };
		const plan = fillFromLast(pounds(0), "squat", facts);
		const row = firstOpen(plan);
		expect(row.typedLbs).toBeUndefined();
		const attempt = beginAttempt(plan, row.id, "op-1");
		expect(attempt?.attempt?.payload).toMatchObject({ unit: "lbs" });
		expect(attempt?.attempt?.payload.weight).toBeCloseTo(135, 0);
	});

	it("still offers a next-load suggestion on an untouched pound plan", () => {
		const plan = pounds(SQUAT_LB);
		expect(suggestionFor(plan, firstOpen(plan), lbHit, SQUAT)).not.toBeNull();
	});

	it("takes a new pound plan from another client while untouched", () => {
		const plan = pounds(SQUAT_LB);
		const next = reconcilePlan(
			plan,
			[
				{
					exerciseId: "squat",
					plannedSets: [1, 2].map(() => ({
						reps: 5,
						weight: 155,
						unit: "lbs" as const,
						percentOfOneRepMax: null,
					})),
				},
			],
			[],
			lookup,
		);
		expect(rowsOf(next, "squat").map(shownLoad)).toEqual([155, 155]);
	});

	it("fills the untouched pound row with a set logged elsewhere", () => {
		const plan = pounds(SQUAT_LB);
		const next = reconcilePlan(plan, [], [lbSet("remote-1", 1)], lookup);
		const rows = rowsOf(next, "squat");
		expect(rows).toHaveLength(2);
		expect(rows.map((row) => row.done)).toEqual([true, false]);
	});

	it("logs what a restored load shows after a manual 1RM is cleared", () => {
		const saved = facts({
			measured: null,
			savedManual: { value: 100, date: 1 },
		});
		let plan = seedPlan(
			[
				{
					exerciseId: "squat",
					plannedSets: [
						{ reps: 5, weight: 175, unit: "lbs", percentOfOneRepMax: 80 },
					],
				},
			],
			[],
			() => saved,
		);
		plan = setManual(plan, "squat", 110, saved).plan;
		const repriced = firstOpen(plan);
		plan = updateRow(
			plan,
			repriced.id,
			applyPercent(repriced, 80, { value: 110 }, saved),
		);
		plan = clearManual(plan, "squat", saved).plan;
		const row = firstOpen(plan);
		expect(shownLoad(row)).toBe(175);
		expect(payloadFor(row, 1).weight).toBeCloseTo(175, 3);
	});

	it("keeps a logged pound set's target in pounds when it is reopened", () => {
		const plan = seedPlan(
			[{ exerciseId: "squat", plannedSets: [] }],
			[lbSet("logged-1", 1)],
			lookup,
		);
		const logged = rowsOf(plan, "squat")[0] as PlanSet;
		expect(logged.plan).toMatchObject({ reps: 5, unit: "lbs" });
	});

	it("still counts a unit switched here as a change", () => {
		const plan = pounds(SQUAT_LB);
		const row = firstOpen(plan);
		const switched = updateRow(plan, row.id, switchUnit(row, "kg", SQUAT));
		expect(
			suggestionFor(switched, firstOpen(switched), lbHit, SQUAT),
		).toBeNull();
		const kgPlan = plannedPlan();
		const kgRow = firstOpen(kgPlan);
		const toPounds = updateRow(
			kgPlan,
			kgRow.id,
			switchUnit(kgRow, "lbs", SQUAT),
		);
		const filled = reconcilePlan(
			toPounds,
			[],
			[{ ...lbSet("remote-2", 1), unit: "kg" as const, weight: 95 }],
			lookup,
		);
		expect(findRow(filled, kgRow.id)?.done).toBe(false);
	});
});
