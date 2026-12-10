import { v } from "convex/values";
import type { TableNames } from "../_generated/dataModel";
import schema from "../schema";

function systemFields<T extends TableNames>(table: T) {
	return { _id: v.id(table), _creationTime: v.number() };
}

/**
 * Stored documents as public functions return them, for their `returns`:
 * each table's schema validator plus the system fields, so a schema change
 * updates the return shape with it.
 */
export const bodyMetricDocument = schema.tables.bodyMetrics.validator.extend(
	systemFields("bodyMetrics"),
);

export const oneRepMaxDocument = schema.tables.oneRepMaxes.validator.extend(
	systemFields("oneRepMaxes"),
);

export const wodDocument = schema.tables.wods.validator.extend(
	systemFields("wods"),
);

export const wodResultDocument = schema.tables.wodResults.validator.extend(
	systemFields("wodResults"),
);

export const hostedWorkoutParticipantDocument =
	schema.tables.hostedWorkoutParticipants.validator.extend(
		systemFields("hostedWorkoutParticipants"),
	);

export const workoutSessionDocument =
	schema.tables.workoutSessions.validator.extend(
		systemFields("workoutSessions"),
	);

export const setDocument = schema.tables.sets.validator.extend(
	systemFields("sets"),
);

export const routineDocument = schema.tables.routines.validator.extend(
	systemFields("routines"),
);

export const hostedWorkoutDocument =
	schema.tables.hostedWorkouts.validator.extend(systemFields("hostedWorkouts"));

export const hostedWorkoutSubmissionDocument =
	schema.tables.hostedWorkoutSubmissions.validator.extend(
		systemFields("hostedWorkoutSubmissions"),
	);
