/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as account from "../account.js";
import type * as accountPortal from "../accountPortal.js";
import type * as activities from "../activities.js";
import type * as bodyMetrics from "../bodyMetrics.js";
import type * as crons from "../crons.js";
import type * as enduranceActivities from "../enduranceActivities.js";
import type * as enduranceGoals from "../enduranceGoals.js";
import type * as energyBalance from "../energyBalance.js";
import type * as exercises from "../exercises.js";
import type * as exportData from "../exportData.js";
import type * as healthImports from "../healthImports.js";
import type * as hostedWorkoutParticipants from "../hostedWorkoutParticipants.js";
import type * as hostedWorkoutSubmissions from "../hostedWorkoutSubmissions.js";
import type * as hostedWorkouts from "../hostedWorkouts.js";
import type * as http from "../http.js";
import type * as jobFailures from "../jobFailures.js";
import type * as lib_appleSignIn from "../lib/appleSignIn.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_bodyMetricLimits from "../lib/bodyMetricLimits.js";
import type * as lib_clerkUsers from "../lib/clerkUsers.js";
import type * as lib_connectedApps from "../lib/connectedApps.js";
import type * as lib_diaryDays from "../lib/diaryDays.js";
import type * as lib_documents from "../lib/documents.js";
import type * as lib_errors from "../lib/errors.js";
import type * as lib_exerciseCatalog from "../lib/exerciseCatalog.js";
import type * as lib_foodPhotos from "../lib/foodPhotos.js";
import type * as lib_goalHistory from "../lib/goalHistory.js";
import type * as lib_hosted from "../lib/hosted.js";
import type * as lib_legacyClients from "../lib/legacyClients.js";
import type * as lib_nutritionAi from "../lib/nutritionAi.js";
import type * as lib_nutritionLibraryIndex from "../lib/nutritionLibraryIndex.js";
import type * as lib_operationReceipt from "../lib/operationReceipt.js";
import type * as lib_personalData from "../lib/personalData.js";
import type * as lib_rotation from "../lib/rotation.js";
import type * as lib_sessionHistory from "../lib/sessionHistory.js";
import type * as lib_strengthReferences from "../lib/strengthReferences.js";
import type * as lib_strengthSession from "../lib/strengthSession.js";
import type * as lib_testDataBaseline from "../lib/testDataBaseline.js";
import type * as lib_validators from "../lib/validators.js";
import type * as lib_watchHttp from "../lib/watchHttp.js";
import type * as lib_watchKeys from "../lib/watchKeys.js";
import type * as lib_watchRateLimits from "../lib/watchRateLimits.js";
import type * as lib_wods from "../lib/wods.js";
import type * as migrations from "../migrations.js";
import type * as nutritionActivityMarker from "../nutritionActivityMarker.js";
import type * as nutritionAi from "../nutritionAi.js";
import type * as nutritionDiary from "../nutritionDiary.js";
import type * as nutritionDrafts from "../nutritionDrafts.js";
import type * as nutritionFoodPhotos from "../nutritionFoodPhotos.js";
import type * as nutritionGoals from "../nutritionGoals.js";
import type * as nutritionLibrary from "../nutritionLibrary.js";
import type * as nutritionReview from "../nutritionReview.js";
import type * as oneRepMaxes from "../oneRepMaxes.js";
import type * as personalMeasures from "../personalMeasures.js";
import type * as progress from "../progress.js";
import type * as rotation from "../rotation.js";
import type * as routines from "../routines.js";
import type * as seed from "../seed.js";
import type * as seedData_wods from "../seedData/wods.js";
import type * as sets from "../sets.js";
import type * as supplementaryServings from "../supplementaryServings.js";
import type * as testData from "../testData.js";
import type * as watch from "../watch.js";
import type * as watchChanges from "../watchChanges.js";
import type * as watchReads from "../watchReads.js";
import type * as wodResults from "../wodResults.js";
import type * as wods from "../wods.js";
import type * as workoutSessions from "../workoutSessions.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  account: typeof account;
  accountPortal: typeof accountPortal;
  activities: typeof activities;
  bodyMetrics: typeof bodyMetrics;
  crons: typeof crons;
  enduranceActivities: typeof enduranceActivities;
  enduranceGoals: typeof enduranceGoals;
  energyBalance: typeof energyBalance;
  exercises: typeof exercises;
  exportData: typeof exportData;
  healthImports: typeof healthImports;
  hostedWorkoutParticipants: typeof hostedWorkoutParticipants;
  hostedWorkoutSubmissions: typeof hostedWorkoutSubmissions;
  hostedWorkouts: typeof hostedWorkouts;
  http: typeof http;
  jobFailures: typeof jobFailures;
  "lib/appleSignIn": typeof lib_appleSignIn;
  "lib/auth": typeof lib_auth;
  "lib/bodyMetricLimits": typeof lib_bodyMetricLimits;
  "lib/clerkUsers": typeof lib_clerkUsers;
  "lib/connectedApps": typeof lib_connectedApps;
  "lib/diaryDays": typeof lib_diaryDays;
  "lib/documents": typeof lib_documents;
  "lib/errors": typeof lib_errors;
  "lib/exerciseCatalog": typeof lib_exerciseCatalog;
  "lib/foodPhotos": typeof lib_foodPhotos;
  "lib/goalHistory": typeof lib_goalHistory;
  "lib/hosted": typeof lib_hosted;
  "lib/legacyClients": typeof lib_legacyClients;
  "lib/nutritionAi": typeof lib_nutritionAi;
  "lib/nutritionLibraryIndex": typeof lib_nutritionLibraryIndex;
  "lib/operationReceipt": typeof lib_operationReceipt;
  "lib/personalData": typeof lib_personalData;
  "lib/rotation": typeof lib_rotation;
  "lib/sessionHistory": typeof lib_sessionHistory;
  "lib/strengthReferences": typeof lib_strengthReferences;
  "lib/strengthSession": typeof lib_strengthSession;
  "lib/testDataBaseline": typeof lib_testDataBaseline;
  "lib/validators": typeof lib_validators;
  "lib/watchHttp": typeof lib_watchHttp;
  "lib/watchKeys": typeof lib_watchKeys;
  "lib/watchRateLimits": typeof lib_watchRateLimits;
  "lib/wods": typeof lib_wods;
  migrations: typeof migrations;
  nutritionActivityMarker: typeof nutritionActivityMarker;
  nutritionAi: typeof nutritionAi;
  nutritionDiary: typeof nutritionDiary;
  nutritionDrafts: typeof nutritionDrafts;
  nutritionFoodPhotos: typeof nutritionFoodPhotos;
  nutritionGoals: typeof nutritionGoals;
  nutritionLibrary: typeof nutritionLibrary;
  nutritionReview: typeof nutritionReview;
  oneRepMaxes: typeof oneRepMaxes;
  personalMeasures: typeof personalMeasures;
  progress: typeof progress;
  rotation: typeof rotation;
  routines: typeof routines;
  seed: typeof seed;
  "seedData/wods": typeof seedData_wods;
  sets: typeof sets;
  supplementaryServings: typeof supplementaryServings;
  testData: typeof testData;
  watch: typeof watch;
  watchChanges: typeof watchChanges;
  watchReads: typeof watchReads;
  wodResults: typeof wodResults;
  wods: typeof wods;
  workoutSessions: typeof workoutSessions;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  migrations: import("@convex-dev/migrations/_generated/component.js").ComponentApi<"migrations">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
