import { accountEn } from "./account";
import { activityEn } from "./activity";
import { appearanceEn } from "./appearance";
import { appleHealthEn } from "./apple-health";
import { appleWatchEn } from "./apple-watch";
import { authErrorsEn } from "./auth-errors";
import { bodyMetricsEn } from "./body-metrics";
import { checkInEn } from "./check-in";
import { commonEn } from "./common";
import { enduranceEn } from "./endurance";
import { enduranceProgressEn } from "./endurance-progress";
import { entryEditorEn } from "./entry-editor";
import { errorsEn } from "./errors";
import { exerciseLibraryEn } from "./exercise-library";
import { feedbackEn } from "./feedback";
import { firstRunEn } from "./first-run";
import { hostedEn } from "./hosted";
import { languageEn } from "./language";
import { localDataEn } from "./local-data";
import { nutritionEn } from "./nutrition";
import { preferencesEn } from "./preferences";
import { profileEn } from "./profile";
import { progressEn } from "./progress";
import { resetPasswordEn } from "./reset-password";
import { rotationEn } from "./rotation";
import { routesEn } from "./routes";
import { secondFactorEn } from "./second-factor";
import { signInEn } from "./sign-in";
import { signUpEn } from "./sign-up";
import { strengthEn } from "./strength";
import { tabsEn } from "./tabs";
import { testDataEn } from "./test-data";
import { trainingEn } from "./training";
import { verifyEmailEn } from "./verify-email";
import { whatsNewEn } from "./whats-new";
import { wodsEn } from "./wods";
import { workoutSummaryEn } from "./workout-summary";
import { workoutToolsEn } from "./workout-tools";
/**
 * The phone's words. Each namespace lives in its own file holding both
 * languages: `xEn`, then `xNl: typeof xEn`, so a key missing in Dutch fails
 * `pnpm --filter @foundry/mobile typecheck` instead of showing a blank label.
 *
 * Deliberately not shared with the web app's `src/lib/i18n/messages/`. There is
 * no web Nutrition UI, so sharing would buy
 * nothing and would couple the two clients' release cadence.
 *
 * No `as const`. The literal types it would produce are exactly what stops
 * the Dutch objects from satisfying this shape.
 */
export const en = {
	testData: testDataEn,
	wods: wodsEn,
	workoutSummary: workoutSummaryEn,
	progress: progressEn,
	bodyMetrics: bodyMetricsEn,
	checkIn: checkInEn,
	hosted: hostedEn,
	workoutTools: workoutToolsEn,
	signIn: signInEn,
	authErrors: authErrorsEn,
	signUp: signUpEn,
	verifyEmail: verifyEmailEn,
	resetPassword: resetPasswordEn,
	secondFactor: secondFactorEn,
	profile: profileEn,
	account: accountEn,
	training: trainingEn,
	rotation: rotationEn,
	strength: strengthEn,
	diaryEntry: entryEditorEn,
	exercises: exerciseLibraryEn,
	activity: activityEn,
	enduranceProgress: enduranceProgressEn,
	endurance: enduranceEn,
	localData: localDataEn,
	tabs: tabsEn,
	routes: routesEn,
	feedback: feedbackEn,
	common: commonEn,
	errors: errorsEn,
	preferences: preferencesEn,
	appearance: appearanceEn,
	appleWatch: appleWatchEn,
	appleHealth: appleHealthEn,
	language: languageEn,
	nutrition: nutritionEn,
	firstRun: firstRunEn,
	whatsNew: whatsNewEn,
};

/** The shape every locale has to provide. */
export type Messages = typeof en;
