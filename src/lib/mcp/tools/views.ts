import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import {
	calculateOneRepMax,
	convertLoad,
	isoWeekKey,
	isRealIsoDate,
	isTimedExercise,
	type LoadUnit,
	type NutrientKey,
	type NutrientValue,
	shiftIsoDate,
	weekStartMonday,
} from "@foundry/core";
import { foodSnapshot } from "@foundry/core/shipped-foods";
import { z } from "zod";
import { MCP_SCOPES } from "../auth";
import {
	type ExerciseProgressResult,
	type FoodLogReviewResult,
	type HomeResult,
	type HomeSession,
	type MacroGoal,
	type MacroKey,
	type Macros,
	PROGRESS_METRICS,
	PROGRESS_RANGES,
	type ProgressRange,
	type WeekActivity,
	type WeekOverviewResult,
} from "../views/types";
import { defineTool, type FoundryBackend, ToolInputError } from "./define";
import { date, libraryFood, libraryServings, meal } from "./nutrition";
import { allExercises } from "./strength";
import {
	startOfZoneDay,
	timeZoneInput,
	zoneDate,
	zoneOffsetMinutes,
} from "./zone";

const DAY_MS = 86_400_000;
const MACRO_NUTRIENTS = {
	energy: "energyKcal",
	protein: "proteinG",
	carbs: "carbsG",
	fat: "fatG",
} as const satisfies Partial<Record<NutrientKey, MacroKey>>;
type MacroNutrient = keyof typeof MACRO_NUTRIENTS;

function isMacroNutrient(key: string): key is MacroNutrient {
	return key in MACRO_NUTRIENTS;
}

/** Trace counts as zero; a missing figure stays null. */
function figure(value: NutrientValue | undefined): number | null {
	if (!value || value.kind === "absent") return null;
	return value.kind === "trace" ? 0 : value.amount;
}

function macrosOf(
	nutrients: Partial<Record<NutrientKey, NutrientValue>>,
): Macros {
	return {
		energyKcal: figure(nutrients.energy),
		proteinG: figure(nutrients.protein),
		carbsG: figure(nutrients.carbs),
		fatG: figure(nutrients.fat),
	};
}

/** Day totals; a day with nothing logged has no figures. */
function totalMacros(
	totals: Readonly<Record<MacroNutrient, { amount: number }>>,
	entryCount: number,
): Macros {
	const amount = (key: MacroNutrient) =>
		entryCount > 0 ? totals[key].amount : null;
	return {
		energyKcal: amount("energy"),
		proteinG: amount("protein"),
		carbsG: amount("carbs"),
		fatG: amount("fat"),
	};
}

function macroGoals(
	goals: readonly { nutrient: string; direction: string; target: number }[],
): MacroGoal[] {
	return goals.flatMap((goal) =>
		isMacroNutrient(goal.nutrient)
			? [
					{
						macro: MACRO_NUTRIENTS[goal.nutrient],
						direction: goal.direction === "max" ? "max" : "min",
						target: goal.target,
					},
				]
			: [],
	);
}

function round1(value: number) {
	return Math.round(value * 10) / 10;
}

async function weekActivities(
	backend: FoundryBackend,
	from: number,
	to: number,
) {
	const activities: WeekActivity[] = [];
	let cursor: string | null = null;
	for (let pages = 0; pages < 5; pages++) {
		const page: Awaited<ReturnType<typeof listActivities>> =
			await listActivities(backend, from, to, cursor);
		for (const item of page.items)
			activities.push({
				...item,
				occurredAt: new Date(item.occurredAt).toISOString(),
			});
		if (page.isDone) break;
		cursor = page.cursor;
	}
	return activities;
}

function listActivities(
	backend: FoundryBackend,
	from: number,
	to: number,
	cursor: string | null,
) {
	return backend.query(api.activities.list, { from, to, limit: 100, cursor });
}

function kcalText(value: number | null) {
	return value === null ? "no kcal figure" : `${Math.round(value)} kcal`;
}

/** What the model reads about a review; the view carries the details. */
function reviewSummary(result: FoodLogReviewResult) {
	let meal = 0;
	let known = false;
	const lines = result.items.map((item) => {
		const serving = item.servings.find(
			(entry) => entry.servingIndex === item.servingIndex,
		);
		const per = serving?.perQuantity.energyKcal ?? null;
		if (per !== null) {
			meal += per * item.quantity;
			known = true;
		}
		return `${item.quantity} × ${serving?.label.en ?? "serving"} ${item.name.en} (${kcalText(per === null ? null : per * item.quantity)})`;
	});
	const next = result.canLog
		? "Nothing is logged yet: the user adjusts the items and logs them from the view."
		: "Nothing is logged: this connection is read-only, so the user logs in the app.";
	return `Showing ${result.items.length} proposed item(s) for ${result.meal} on ${result.date}: ${lines.join("; ")}. Meal ${kcalText(known ? meal : null)}; already logged that day ${kcalText(result.logged.energyKcal)}. ${next}`;
}

/** One Monday-to-Sunday week in `timeZone` (UTC when omitted). */
async function weekOverview(
	backend: FoundryBackend,
	now: Date,
	weekStart: string | undefined,
	timeZone: string | undefined,
): Promise<WeekOverviewResult> {
	const zone = timeZone ?? "UTC";
	const todayDate = zoneDate(now.getTime(), zone);
	if (weekStart !== undefined && !isRealIsoDate(weekStart))
		throw new ToolInputError("weekStart must be a real YYYY-MM-DD date.");
	const start = weekStartMonday(weekStart ?? todayDate);
	const dates = Array.from({ length: 7 }, (_, index) =>
		shiftIsoDate(start, index),
	);
	const [fetched, review] = await Promise.all([
		weekActivities(
			backend,
			startOfZoneDay(start, zone),
			startOfZoneDay(shiftIsoDate(start, 7), zone),
		),
		backend.query(api.nutritionReview.week, {
			startDate: start,
			today: todayDate,
		}),
	]);
	// The query bounds are the week's edges already; this keeps a boundary
	// instant on the wrong side of a DST change out of the totals too.
	const localDay = (activity: WeekActivity) =>
		zoneDate(Date.parse(activity.occurredAt), zone);
	const activities = fetched.filter((activity) =>
		dates.includes(localDay(activity)),
	);
	const days = dates.map((day) => {
		const nutrition = review.days.find((entry) => entry.date === day);
		return {
			date: day,
			activities: activities
				.filter((activity) => localDay(activity) === day)
				.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt)),
			nutrition: nutrition
				? {
						entryCount: nutrition.entryCount,
						...totalMacros(nutrition.totals, nutrition.entryCount),
					}
				: {
						entryCount: 0,
						energyKcal: null,
						proteinG: null,
						carbsG: null,
						fatG: null,
					},
			goals: macroGoals(nutrition?.goals ?? []),
		};
	});
	const count = (sport: WeekActivity["sport"]) =>
		activities.filter((activity) => activity.sport === sport).length;
	const result: WeekOverviewResult = {
		view: "week-overview",
		timeZone: zone,
		weekStart: start,
		weekEnd: dates[6],
		previousWeekStart: shiftIsoDate(start, -7),
		nextWeekStart: shiftIsoDate(start, 7),
		isCurrentWeek: start === weekStartMonday(todayDate),
		days,
		training: {
			strengthSessions: count("strength"),
			runs: count("running"),
			rides: count("cycling"),
			distanceMeters: activities.reduce(
				(sum, activity) => sum + (activity.distanceMeters ?? 0),
				0,
			),
			durationSeconds: activities.reduce(
				(sum, activity) => sum + activity.durationSeconds,
				0,
			),
		},
		nutrition: {
			loggedDays: days.filter((day) => day.nutrition.entryCount > 0).length,
			energyAverageKcal: review.averages.energy ?? null,
			proteinAverageG: review.averages.protein ?? null,
			goals: days[6].goals,
		},
	};
	return result;
}

/** The active Strength Session, else the latest one in the last year. */
async function homeSession(
	backend: FoundryBackend,
	now: Date,
): Promise<HomeSession | null> {
	const active = await backend.query(api.workoutSessions.getActive, {});
	let session = active;
	if (!session) {
		const page = await backend.query(api.activities.list, {
			sport: "strength",
			from: now.getTime() - 365 * DAY_MS,
			to: now.getTime() + DAY_MS,
			limit: 1,
			cursor: null,
		});
		const latest = page.items[0];
		session = latest
			? await backend.query(api.workoutSessions.getById, {
					id: latest.id as Id<"workoutSessions">,
				})
			: null;
	}
	if (!session) return null;
	const [sets, exercises] = await Promise.all([
		backend.query(api.sets.listForSession, { sessionId: session._id }),
		allExercises(backend),
	]);
	// Planned Exercises first, in plan order, then any logged outside the plan.
	const ids = [
		...new Set([
			...(session.exercises ?? []).map((entry) => entry.exerciseId),
			...sets.map((set) => set.exerciseId),
		]),
	];
	return {
		id: session._id,
		name: session.name,
		status: session.status,
		startedAt: new Date(session.startTime).toISOString(),
		setCount: sets.length,
		exercises: ids.flatMap((id) => {
			const exercise = exercises.find((entry) => entry._id === id);
			return exercise ? [{ id, name: exercise.name }] : [];
		}),
	};
}

async function home(
	backend: FoundryBackend,
	now: Date,
	timeZone: string | undefined,
): Promise<HomeResult> {
	const zone = timeZone ?? "UTC";
	const date = zoneDate(now.getTime(), zone);
	const [day, goals, session, week] = await Promise.all([
		backend.query(api.nutritionDiary.day, { date }),
		backend.query(api.nutritionGoals.forDate, { date }),
		homeSession(backend, now),
		weekOverview(backend, now, undefined, zone),
	]);
	return {
		view: "home",
		timeZone: zone,
		today: {
			date,
			nutrition: {
				entryCount: day.entries.length,
				...totalMacros(day.totals, day.entries.length),
			},
			goals: goals.basis === "effective" ? macroGoals(goals.goals) : [],
		},
		session,
		week: {
			weekStart: week.weekStart,
			training: week.training,
			loggedDays: week.nutrition.loggedDays,
			energyAverageKcal: week.nutrition.energyAverageKcal,
		},
	};
}

function homeSummary(result: HomeResult) {
	const { today, session, week } = result;
	const sessionText = session
		? `${session.status === "active" ? "Active" : "Latest"} Strength Session${session.name ? ` "${session.name}"` : ""} started ${session.startedAt} with ${session.setCount} set(s)`
		: "No Strength Session in the last year";
	return `Showing Foundry home for ${today.date}: ${kcalText(today.nutrition.energyKcal)} logged today in ${today.nutrition.entryCount} entr${today.nutrition.entryCount === 1 ? "y" : "ies"}. ${sessionText}. This week (from ${week.weekStart}): ${week.training.strengthSessions} strength session(s), ${week.training.runs} run(s), ${week.training.rides} ride(s); nutrition logged on ${week.loggedDays} day(s).`;
}

const RANGE_DAYS: Record<ProgressRange, number> = {
	"4w": 28,
	"12w": 84,
	"1y": 365,
};

export const viewTools = [
	defineTool({
		name: "show_week_overview",
		title: "Show week overview",
		description:
			"Show one Monday-to-Sunday week as an interactive view: Strength Sessions, Runs, and Rides per day, and nutrition against goals. Defaults to this week. Days are calendar days in timeZone (UTC when omitted).",
		access: "read",
		view: "week-overview",
		input: {
			weekStart: date
				.optional()
				.describe(
					"Any day in the week to show, YYYY-MM-DD; the view starts on its Monday",
				),
			timeZone: timeZoneInput,
		},
		run: ({ weekStart, timeZone }, { backend, now }) =>
			weekOverview(backend, now(), weekStart, timeZone),
	}),
	defineTool({
		name: "review_food_log",
		title: "Review food log",
		description:
			"Show proposed Nutrition Diary entries as an interactive view before logging: each food with kcal and macros, and the day's totals against goals. The user can change servings, remove items, and log them from the view. Use food IDs and servingIndex values from search_foods. Logs nothing by itself.",
		access: "read",
		view: "food-log",
		summary: reviewSummary,
		input: {
			date,
			meal,
			items: z
				.array(
					z.object({
						foodId: z.string().min(1),
						servingIndex: z.number().int().min(0),
						quantity: z.number().positive().max(10000),
					}),
				)
				.min(1)
				.max(20),
		},
		async run({ date: day, meal, items }, { backend, access }) {
			const [reviewItems, logged, goals] = await Promise.all([
				Promise.all(
					items.map(async (item) => {
						const source = await libraryFood(backend, item.foodId);
						const servings = libraryServings(source);
						if (!servings[item.servingIndex])
							throw new ToolInputError(
								`Unknown servingIndex for ${item.foodId}. Use one from search_foods.`,
							);
						return {
							foodId: item.foodId,
							name: { en: source.food.name.en, nl: source.food.name.nl },
							servingIndex: item.servingIndex,
							quantity: item.quantity,
							servings: servings.map((serving, servingIndex) => ({
								servingIndex,
								label: { en: serving.label.en, nl: serving.label.nl },
								perQuantity: macrosOf(
									foodSnapshot(source, serving, 1).nutrients,
								),
							})),
						};
					}),
				),
				backend.query(api.nutritionDiary.day, { date: day }),
				backend.query(api.nutritionGoals.forDate, { date: day }),
			]);
			const result: FoodLogReviewResult = {
				view: "food-log",
				reviewId: crypto.randomUUID(),
				date: day,
				meal,
				canLog: access.scopes.has(MCP_SCOPES.write),
				items: reviewItems,
				logged: {
					entryCount: logged.entries.length,
					...totalMacros(logged.totals, logged.entries.length),
				},
				goals: goals.basis === "effective" ? macroGoals(goals.goals) : [],
			};
			return result;
		},
	}),
	defineTool({
		name: "show_exercise_progress",
		title: "Show exercise progress",
		description:
			"Show one Exercise's progress as an interactive view: estimated 1RM or top set per Strength Session, weekly volume, and recorded 1RMs over 4 weeks, 12 weeks, or a year. Warm-ups are left out.",
		access: "read",
		view: "exercise-progress",
		input: {
			exerciseId: z.string().min(1).describe("Exercise ID from list_exercises"),
			range: z.enum(PROGRESS_RANGES).default("12w"),
			metric: z
				.enum(PROGRESS_METRICS)
				.default("e1rm")
				.describe(
					"e1rm: Epley estimate of the best set; topSet: heaviest load",
				),
			timeZone: timeZoneInput,
		},
		async run({ exerciseId, range, metric, timeZone }, { backend, now }) {
			const zone = timeZone ?? "UTC";
			const [exercises, history, volume, records] = await Promise.all([
				allExercises(backend),
				backend.query(api.exercises.getHistory, { exerciseId }),
				backend.query(api.progress.weeklyVolume, {
					exerciseId,
					// One offset for the whole history: a set within an hour of
					// midnight on the other side of a DST change can land a week off.
					timeZone: zone,
					utcOffsetMinutes: zoneOffsetMinutes(now().getTime(), zone),
				}),
				backend.query(api.oneRepMaxes.listForExercise, { exerciseId }),
			]);
			const exercise = exercises.find((entry) => entry._id === exerciseId);
			if (!exercise)
				throw new ToolInputError(
					"Exercise not found. Use an ID from list_exercises.",
				);
			const fromMs = now().getTime() - RANGE_DAYS[range] * DAY_MS;
			const from = zoneDate(fromMs, zone);
			const unit: LoadUnit =
				history.at(-1)?.unit ?? records.at(-1)?.unit ?? "kg";
			const sessions = new Map<
				string,
				{ date: string; value: number; weight: number; reps: number }
			>();
			for (const set of history) {
				if (set.loggedAt < fromMs || set.setType === "warmup") continue;
				if (set.reps < 1 || set.weight <= 0) continue;
				// A hold counts seconds, not reps: no load progress or e1RM.
				if (isTimedExercise(exercise)) continue;
				const weight = round1(convertLoad(set.weight, set.unit, unit));
				const value =
					metric === "e1rm"
						? calculateOneRepMax(weight, set.reps).value
						: weight;
				const best = sessions.get(set.sessionId);
				if (
					best &&
					(best.value > value ||
						(best.value === value && best.reps >= set.reps))
				)
					continue;
				sessions.set(set.sessionId, {
					date: zoneDate(set.sessionDate, zone),
					value,
					weight,
					reps: set.reps,
				});
			}
			const points = [...sessions.values()].sort((a, b) =>
				a.date.localeCompare(b.date),
			);
			const values = points.map((point) => point.value);
			const fromWeek = isoWeekKey(from);
			const result: ExerciseProgressResult = {
				view: "exercise-progress",
				timeZone: zone,
				exercise: { id: exerciseId, name: exercise.name },
				range,
				metric,
				from,
				unit,
				points,
				weeklyVolume: volume
					.filter((week) => week.week >= fromWeek)
					.map((week) => ({
						week: week.week,
						volume: Math.round(convertLoad(week.volume, "kg", unit)),
					})),
				oneRepMaxes: records
					.filter((record) => record.date >= fromMs)
					.sort((a, b) => a.date - b.date)
					.map((record) => ({
						date: zoneDate(record.date, zone),
						value: record.value,
						unit: record.unit,
						source: record.source,
					})),
				summary: {
					sessions: points.length,
					latest: values.at(-1) ?? null,
					best: values.length ? Math.max(...values) : null,
					change:
						values.length >= 2
							? round1((values.at(-1) ?? 0) - values[0])
							: null,
				},
			};
			return result;
		},
	}),
	defineTool({
		name: "open_foundry",
		title: "Open Foundry",
		description:
			"Open Foundry as an interactive view: today's nutrition against goals, the active or latest Strength Session, and this week, with links to the week overview and exercise progress. Every input is optional; days are calendar days in timeZone (UTC when omitted).",
		access: "read",
		view: "home",
		// Claude lists this tool as an app the user can open from the Artifacts
		// page or pin to the sidebar.
		meta: { "openai/ui": { entrypoints: [{ type: "global" }] } },
		summary: homeSummary,
		input: { timeZone: timeZoneInput },
		run: ({ timeZone }, { backend, now }) => home(backend, now(), timeZone),
	}),
];
