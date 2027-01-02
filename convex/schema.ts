import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
	captureDraft,
	diarySnapshotFields,
	enduranceEnvironment,
	enduranceSport,
	equipment,
	exerciseCategory,
	exerciseMeasure,
	exerciseReference,
	hostedLevel,
	libraryCategory,
	libraryRecordKind,
	loadUnit,
	mealSlot,
	measuredUnit,
	nutrientKey,
	nutritionGoal,
	oneRepMaxSource,
	operationReceiptKind,
	plannedSet,
	recordSource,
	rxScaled,
	setReferenceSource,
	setType,
	strengthReferenceSnapshots,
	testDataMarker,
	wodDefinitionFields,
	wodMovement,
	wodScoreFields,
} from "./lib/validators";

export default defineSchema({
	/**
	 * The verified Sign in with Apple users (`sub`) Clerk links to an AppElent
	 * login, mirrored from Clerk's `user.created`/`user.updated` webhook so web
	 * Apple revocation can bind a code to the caller without a Clerk admin key.
	 * Only logins with an Apple link, or a deleted login's tombstone, have a
	 * row; `clerkUpdatedAt` is the Clerk user's `updated_at`, so an older
	 * delivery never overwrites a newer one. The tombstone stays a week: no
	 * Apple users and `clerkUpdatedAt` `Number.MAX_SAFE_INTEGER`, so a late
	 * delivery stores nothing (`purgeDeletedUser`).
	 */
	appleSignInLinks: defineTable({
		userId: v.string(),
		appleUserIds: v.array(v.string()),
		clerkUpdatedAt: v.number(),
	}).index("by_user", ["userId"]),
	// Holds finished exercise-migration runs only; drop it once those rows are deleted.
	exerciseMigrations: defineTable({
		key: v.literal("shipped-v1"),
		generation: v.number(),
		dryRun: v.boolean(),
		phase: v.union(
			v.literal("defaults"),
			v.literal("sets"),
			v.literal("oneRepMaxes"),
			v.literal("routines"),
			v.literal("hostedWorkouts"),
			v.literal("finalize"),
			v.literal("complete"),
			v.literal("blocked"),
		),
		verifying: v.boolean(),
		cursor: v.union(v.string(), v.null()),
		batchSize: v.number(),
		mappings: v.record(v.string(), v.string()),
		scanned: v.record(v.string(), v.number()),
		changed: v.record(v.string(), v.number()),
		mappedExercises: v.optional(v.number()),
		error: v.optional(v.string()),
		startedAt: v.number(),
		completedAt: v.optional(v.number()),
	}).index("by_key", ["key"]),

	nutritionGoalVersions: defineTable({
		userId: v.string(),
		effectiveFrom: v.string(),
		// One complete goal set per version, an empty set included, so replacing
		// one effective date is atomic and every other date stays as it was.
		goals: v.array(nutritionGoal),
		// Only on the first version: the legacy goals frozen so dates before it
		// keep their goals.
		referenceGoals: v.optional(v.array(nutritionGoal)),
		// Written only by in-app Load test data; Clear selects on it (docs/contracts/test-data.md).
		isTestData: testDataMarker,
	})
		.index("by_user_test_data", ["userId", "isTestData"])
		.index("by_user_effectiveFrom", ["userId", "effectiveFrom"])
		.index("by_user", ["userId"]),

	nutritionGoalPreferences: defineTable({
		userId: v.string(),
		// Empty means the default order: rows a goal rate or Accept creates start so.
		displayOrder: v.array(nutrientKey),
		// Weekly weight change the check-in aims for, in kg; absent means maintain (ADR 0021).
		goalRate: v.optional(v.number()),
		/** The Monday of the last check-in the person accepted (APP-1221). */
		checkInAppliedFrom: v.optional(v.string()),
	}).index("by_user", ["userId"]),

	nutritionLibraryRecords: defineTable({
		userId: v.string(),
		recordId: v.string(),
		recordKind: libraryRecordKind,
		// Opaque validated JSON, so device-minted ids survive unchanged.
		payload: v.optional(v.string()),
		// Older builds stamped 1–3; kept optional until stored values are cleared.
		schemaVersion: v.optional(v.number()),
		revision: v.number(),
		deleted: v.boolean(),
		updatedAt: v.number(),
		name: v.optional(v.string()),
		searchText: v.optional(v.string()),
		category: v.optional(libraryCategory),
		barcode: v.optional(v.string()),
		forkedFrom: v.optional(v.string()),
		// Written only by in-app Load test data; Clear selects on it (docs/contracts/test-data.md).
		isTestData: testDataMarker,
	})
		.index("by_user_test_data", ["userId", "isTestData"])
		.index("by_user_and_record", ["userId", "recordId"])
		.index("by_user_deleted_name", ["userId", "deleted", "name"])
		.index("by_user_deleted_category_name", [
			"userId",
			"deleted",
			"category",
			"name",
		])
		.index("by_user_barcode", ["userId", "barcode", "deleted"])
		.index("by_user_fork", ["userId", "forkedFrom", "deleted"])
		.searchIndex("search_library", {
			searchField: "searchText",
			filterFields: ["userId", "deleted", "category"],
		}),

	nutritionLibraryOperationReceipts: defineTable({
		userId: v.string(),
		operationId: v.string(),
		payload: v.string(),
		result: v.string(),
		createdAt: v.number(),
	}).index("by_user_and_operation", ["userId", "operationId"]),

	nutritionFoodPhotos: defineTable({
		userId: v.string(),
		storageId: v.id("_storage"),
	})
		.index("by_storage", ["storageId"])
		.index("by_user", ["userId"]),

	nutritionCaptureDrafts: defineTable({
		userId: v.string(),
		recordId: v.string(),
		date: v.string(),
		meal: mealSlot,
		note: v.string(),
		deleted: v.boolean(),
		createdAt: v.number(),
		updatedAt: v.number(),
		// Written only by in-app Load test data; Clear selects on it (docs/contracts/test-data.md).
		isTestData: testDataMarker,
	})
		.index("by_user_test_data", ["userId", "isTestData"])
		.index("by_user_and_record", ["userId", "recordId"])
		.index("by_user_and_deleted_and_date", ["userId", "deleted", "date"]),

	nutritionCaptureDraftCounts: defineTable({
		userId: v.string(),
		date: v.string(),
		count: v.number(),
	}).index("by_user_and_date", ["userId", "date"]),

	nutritionCaptureDraftReceipts: defineTable({
		userId: v.string(),
		operationId: v.string(),
		payload: v.string(),
		result: v.union(captureDraft, v.null()),
	}).index("by_user_and_operation", ["userId", "operationId"]),

	// Analyses per account per UTC day; bookkeeping only, no personal content.
	nutritionAiUsage: defineTable({
		userId: v.string(),
		day: v.string(),
		count: v.number(),
		// Candidate selections still allowed: one per analysis.
		choices: v.optional(v.number()),
	}).index("by_user_and_day", ["userId", "day"]),

	personalMeasures: defineTable({
		userId: v.string(),
		name: v.string(),
		normalizedName: v.string(),
		amount: v.number(),
		unit: measuredUnit,
		order: v.number(),
	})
		.index("by_user_and_order", ["userId", "order"])
		.index("by_user_and_normalized_name", ["userId", "normalizedName"]),

	supplementaryServings: defineTable({
		userId: v.string(),
		foodId: v.string(),
		name: v.string(),
		normalizedName: v.string(),
		amount: v.number(),
		unit: measuredUnit,
	})
		.index("by_userId_and_foodId", ["userId", "foodId"])
		.index("by_userId_and_foodId_and_normalizedName", [
			"userId",
			"foodId",
			"normalizedName",
		]),

	nutritionDiaryEntries: defineTable({
		userId: v.string(),
		...diarySnapshotFields,
		loggedAt: v.number(),
		// Written only by in-app Load test data; Clear selects on it (docs/contracts/test-data.md).
		isTestData: testDataMarker,
	})
		.index("by_user_test_data", ["userId", "isTestData"])
		.index("by_user", ["userId"])
		.index("by_user_date", ["userId", "date"])
		.index("by_user_combo_group", ["userId", "comboGroup.id"])
		.index("by_user_client_entry", ["userId", "clientEntryId"]),

	nutritionDiaryOperationReceipts: defineTable({
		userId: v.string(),
		operationId: v.string(),
		payload: v.string(),
		result: v.string(),
		createdAt: v.number(),
	}).index("by_user_and_operation", ["userId", "operationId"]),

	// A logged past day counts as complete for the expenditure estimate unless
	// it has a row here: the person unmarked it (ADR 0021). Missing row = complete.
	nutritionDayExclusions: defineTable({
		userId: v.string(),
		date: v.string(),
	}).index("by_user_date", ["userId", "date"]),

	nutritionDiaryDayVersions: defineTable({
		userId: v.string(),
		date: v.string(),
		revision: v.number(),
	}).index("by_user_date", ["userId", "date"]),

	nutritionGoals: defineTable({
		userId: v.string(),
		...nutritionGoal.fields,
	}).index("by_user", ["userId"]),

	exercises: defineTable({
		name: v.string(),
		muscleGroups: v.array(v.string()),
		category: exerciseCategory,
		equipment,
		notes: v.optional(v.string()),
		instructions: v.optional(v.array(v.string())),
		weightIncrement: v.optional(v.number()),
		// What its sets' `reps` hold. Absent, as on every row from before the field
		// existed, counts reps.
		measure: v.optional(exerciseMeasure),
		// New rows are personal. `isDefault` rows without a `userId` are retained
		// copies of the catalog that used to be seeded; `shippedExerciseId` names
		// their shipped exercise.
		isDefault: v.boolean(),
		shippedExerciseId: v.optional(v.string()),
		userId: v.optional(v.string()),
		// Written only by in-app Load test data; Clear selects on it (docs/contracts/test-data.md).
		isTestData: testDataMarker,
	})
		.index("by_user_test_data", ["userId", "isTestData"])
		.index("by_user", ["userId"]),

	workoutSessions: defineTable({
		userId: v.string(),
		date: v.number(),
		startTime: v.number(),
		endTime: v.optional(v.number()),
		name: v.optional(v.string()),
		routineId: v.optional(v.id("routines")),
		// Absent on legacy sessions: their recorded history is not reclassified.
		exercises: v.optional(
			v.array(
				v.object({
					exerciseId: exerciseReference,
					references: v.optional(strengthReferenceSnapshots),
					plannedSets: v.array(plannedSet),
				}),
			),
		),
		status: v.union(
			v.literal("active"),
			v.literal("completed"),
			v.literal("cancelled"),
		),
		// Written only by in-app Load test data; Clear selects on it (docs/contracts/test-data.md).
		isTestData: testDataMarker,
	})
		.index("by_user_test_data", ["userId", "isTestData"])
		.index("by_user", ["userId"])
		.index("by_user_status", ["userId", "status"])
		.index("by_user_status_date", ["userId", "status", "date"])
		.index("by_user_date", ["userId", "date"]),

	activities: defineTable({
		userId: v.string(),
		clientEntryId: v.string(),
		sport: enduranceSport,
		occurredAt: v.number(),
		durationSeconds: v.number(),
		title: v.optional(v.string()),
		notes: v.optional(v.string()),
		// Set only by the Apple Health import; absent means logged by hand.
		source: v.optional(recordSource),
		createdAt: v.number(),
		updatedAt: v.number(),
		// Written only by in-app Load test data; Clear selects on it (docs/contracts/test-data.md).
		isTestData: testDataMarker,
	})
		.index("by_user_test_data", ["userId", "isTestData"])
		.index("by_user_client_entry", ["userId", "clientEntryId"])
		.index("by_user_occurred_at", ["userId", "occurredAt"])
		.index("by_user_sport_occurred_at", ["userId", "sport", "occurredAt"]),

	enduranceActivityDetails: defineTable({
		activityId: v.id("activities"),
		userId: v.string(),
		distanceMeters: v.number(),
		environment: v.optional(enduranceEnvironment),
		elevationGainMeters: v.optional(v.number()),
		averageHeartRate: v.optional(v.number()),
		// Read-only, set by the Apple Health import.
		maxHeartRate: v.optional(v.number()),
		effort: v.optional(v.number()),
		// Best-effort ranking (APP-1860, ADR 0019): `bestEffortRank` from
		// `@foundry/core`, written with the Activity. Runs carry a pace band;
		// `secondsPerKm` is absent when the distance or duration is zero.
		sport: enduranceSport,
		occurredAt: v.number(),
		paceBandMeters: v.optional(v.number()),
		secondsPerKm: v.optional(v.number()),
	})
		.index("by_activity", ["activityId"])
		.index("by_user", ["userId"])
		.index("by_user_sport_band_pace", [
			"userId",
			"sport",
			"paceBandMeters",
			"secondsPerKm",
			"occurredAt",
		])
		.index("by_user_sport_distance", [
			"userId",
			"sport",
			"distanceMeters",
			"occurredAt",
		]),

	// One optional weekly distance goal per sport (APP-1816). Whole kilometres.
	enduranceGoals: defineTable({
		userId: v.string(),
		sport: enduranceSport,
		weeklyDistanceMeters: v.number(),
	}).index("by_user_sport", ["userId", "sport"]),

	sets: defineTable({
		userId: v.string(),
		sessionId: v.id("workoutSessions"),
		exerciseId: exerciseReference,
		setNumber: v.number(),
		reps: v.number(),
		weight: v.number(),
		unit: loadUnit,
		rpe: v.optional(v.number()),
		notes: v.optional(v.string()),
		setType,
		// The reps the set was planned at (APP-1223), so a next-load suggestion can
		// judge it. Absent: no plan, or logged before APP-1223; for a session
		// where no set stored it, the Planned Set at the same position among
		// non-warm-up sets says it.
		plannedReps: v.optional(v.number()),
		loggedAt: v.number(),
		// Left by an earlier development schema; no new writes.
		estimatedMax: v.optional(v.number()),
		performanceVerified: v.optional(v.boolean()),
		referenceKind: v.optional(setReferenceSource),
		referenceValueKg: v.optional(v.number()),
	})
		.index("by_session", ["sessionId"])
		.index("by_user", ["userId"])
		.index("by_user_exercise", ["userId", "exerciseId"])
		.index("by_user_exercise_logged_at", ["userId", "exerciseId", "loggedAt"])
		.index("by_strength_reference", [
			"userId",
			"exerciseId",
			"referenceKind",
			"referenceValueKg",
		]),

	strengthLogReceipts: defineTable({
		userId: v.string(),
		operationId: v.string(),
		payload: v.string(),
		setId: v.id("sets"),
	}).index("by_user_and_operation", ["userId", "operationId"]),

	/** Retry receipts for create mutations that take an optional operationId. */
	operationReceipts: defineTable({
		userId: v.string(),
		operationId: v.string(),
		kind: operationReceiptKind,
		payload: v.string(),
		resultId: v.string(),
	}).index("by_user_and_operation", ["userId", "operationId"]),

	oneRepMaxes: defineTable({
		userId: v.string(),
		exerciseId: exerciseReference,
		value: v.number(),
		unit: loadUnit,
		date: v.number(),
		source: oneRepMaxSource,
		formula: v.optional(v.string()),
		sourceSetId: v.optional(v.id("sets")),
		// Written only by in-app Load test data; Clear selects on it (docs/contracts/test-data.md).
		isTestData: testDataMarker,
	})
		.index("by_user_test_data", ["userId", "isTestData"])
		.index("by_user", ["userId"])
		.index("by_user_exercise", ["userId", "exerciseId"])
		.index("by_best", ["userId", "exerciseId", "source", "unit", "value"]),

	bodyWeights: defineTable({
		metricId: v.id("bodyMetrics"),
		userId: v.string(),
		date: v.number(),
		created: v.number(),
		weight: v.number(),
		unit: loadUnit,
		source: v.optional(recordSource),
	})
		.index("by_metric", ["metricId"])
		.index("by_user_date", ["userId", "date", "created"])
		.index("by_user_source_date", ["userId", "source", "date", "created"]),

	bodyFatReadings: defineTable({
		metricId: v.id("bodyMetrics"),
		userId: v.string(),
		date: v.number(),
		created: v.number(),
		bodyFatPct: v.number(),
	})
		.index("by_metric", ["metricId"])
		.index("by_user_date", ["userId", "date", "created"]),

	bodyMetrics: defineTable({
		userId: v.string(),
		date: v.number(),
		weight: v.optional(v.number()),
		unit: loadUnit,
		bodyFatPct: v.optional(v.number()),
		measurements: v.optional(
			v.object({
				chest: v.optional(v.number()),
				waist: v.optional(v.number()),
				arms: v.optional(v.number()),
				thighs: v.optional(v.number()),
			}),
		),
		notes: v.optional(v.string()),
		// Set only by the Apple Health import; absent means logged by hand.
		source: v.optional(recordSource),
		// Written only by in-app Load test data; Clear selects on it (docs/contracts/test-data.md).
		isTestData: testDataMarker,
	})
		.index("by_user_test_data", ["userId", "isTestData"])
		.index("by_user", ["userId"])
		.index("by_user_date", ["userId", "date"]),

	// Apple Health items this account has seen: imported, or left unchecked
	// in a review. A row keeps a deleted item from coming back (ADR 0019).
	healthImports: defineTable({
		userId: v.string(),
		// "workout:<HealthKit UUID>" or "weight:<YYYY-MM-DD>".
		key: v.string(),
	}).index("by_user_key", ["userId", "key"]),

	routines: defineTable({
		userId: v.string(),
		name: v.string(),
		exercises: v.array(
			v.object({
				exerciseId: exerciseReference,
				defaultSets: v.number(),
				defaultReps: v.number(),
				defaultWeight: v.optional(v.number()),
			}),
		),
		// Next-load suggestions (APP-1223). Absent means on; only `false` is stored.
		loadSuggestions: v.optional(v.boolean()),
		// Written only by in-app Load test data; Clear selects on it (docs/contracts/test-data.md).
		isTestData: testDataMarker,
	})
		.index("by_user_test_data", ["userId", "isTestData"])
		.index("by_user", ["userId"]),

	/**
	 * The account's routine rotation (APP-1224, ADR 0020): routines in the
	 * order they are trained, repeats allowed, and the position of the next
	 * one. One row per account; no row means no rotation.
	 */
	trainingRotations: defineTable({
		userId: v.string(),
		routineIds: v.array(v.id("routines")),
		nextIndex: v.number(),
	}).index("by_user", ["userId"]),

	wods: defineTable({
		// Absent on the benchmark catalog (`isDefault`), which the seed owns.
		userId: v.optional(v.string()),
		...wodDefinitionFields,
		movements: v.array(wodMovement),
		isDefault: v.boolean(),
	})
		.index("by_user", ["userId"])
		.index("by_default", ["isDefault"])
		.index("by_name", ["name"]),

	wodResults: defineTable({
		userId: v.string(),
		wodId: v.id("wods"),
		sessionId: v.optional(v.id("workoutSessions")),
		date: v.number(),
		rxScaled,
		...wodScoreFields,
	})
		.index("by_user", ["userId"])
		.index("by_user_wod", ["userId", "wodId"])
		.index("by_session", ["sessionId"]),

	hostedWorkouts: defineTable({
		hostUserId: v.string(),
		title: v.string(),
		notes: v.optional(v.string()),
		scheduledAt: v.optional(v.number()),
		status: v.union(v.literal("draft"), v.literal("open"), v.literal("closed")),
		joinToken: v.string(),
		hostParticipation: v.union(
			v.literal("hostOnly"),
			v.literal("hostAndParticipate"),
		),
		createdAt: v.number(),
		openedAt: v.optional(v.number()),
		closedAt: v.optional(v.number()),
		template: v.object({
			strengthBlocks: v.array(
				v.object({
					blockId: v.string(),
					exerciseId: v.optional(exerciseReference),
					exerciseName: v.string(),
					instructions: v.optional(v.string()),
					defaultSets: v.optional(v.number()),
					defaultReps: v.optional(v.number()),
					defaultWeight: v.optional(v.number()),
					unit: v.optional(loadUnit),
					percentageOfOneRepMax: v.optional(v.number()),
				}),
			),
			wodBlocks: v.array(
				v.object({
					blockId: v.string(),
					wodId: v.optional(v.id("wods")),
					...wodDefinitionFields,
					levels: v.array(
						v.object({
							level: hostedLevel,
							label: v.string(),
							description: v.optional(v.string()),
							movements: v.array(wodMovement),
						}),
					),
				}),
			),
		}),
	})
		.index("by_host", ["hostUserId"])
		.index("by_join_token", ["joinToken"]),

	hostedWorkoutParticipants: defineTable({
		hostedWorkoutId: v.id("hostedWorkouts"),
		userId: v.string(),
		sessionId: v.id("workoutSessions"),
		joinedAt: v.number(),
		displayName: v.optional(v.string()),
	})
		.index("by_hosted_workout", ["hostedWorkoutId"])
		.index("by_user", ["userId"])
		.index("by_hosted_workout_user", ["hostedWorkoutId", "userId"])
		.index("by_session", ["sessionId"]),

	hostedWorkoutSubmissions: defineTable({
		hostedWorkoutId: v.id("hostedWorkouts"),
		participantId: v.optional(v.id("hostedWorkoutParticipants")),
		guestName: v.optional(v.string()),
		// Random per-browser key a guest submits with, so two guests with the
		// same name keep separate rows and a guest can later claim theirs. Never
		// sent back to clients.
		guestKey: v.optional(v.string()),
		// Personal-library records created for a signed-in athlete's submission,
		// linked so a re-submit reuses them. Absent for guest submissions.
		wodId: v.optional(v.id("wods")),
		wodResultId: v.optional(v.id("wodResults")),
		wodBlockId: v.string(),
		level: hostedLevel,
		...wodScoreFields,
		submittedAt: v.number(),
	})
		.index("by_hosted_workout", ["hostedWorkoutId"])
		.index("by_hosted_workout_wod", ["hostedWorkoutId", "wodBlockId"])
		.index("by_participant", ["participantId"]),

	/**
	 * Paired Apple Watches (APP-1179, `docs/contracts/watch-api.md`). Only the
	 * key's SHA-256 is kept; revoking deletes the row. `sessionId` is the Clerk
	 * session of the phone that paired it: the row goes when that session ends.
	 */
	watchDevices: defineTable({
		userId: v.string(),
		keyHash: v.string(),
		installId: v.string(),
		sessionId: v.optional(v.string()),
		createdAt: v.number(),
		lastSeenAt: v.optional(v.number()),
	})
		.index("by_key_hash", ["keyHash"])
		.index("by_user", ["userId"])
		.index("by_user_and_install", ["userId", "installId"]),
});
