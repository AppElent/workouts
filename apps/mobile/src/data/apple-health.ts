/**
 * The only door to Apple Health (ADR 0019). Everything else reads Health
 * through these functions, so screens and the import logic can be tested with
 * a stand-in and the native module stays in one file.
 *
 * Read only: Foundry asks for workouts, heart rate and body mass, never writes,
 * and registers no background delivery. iOS does not say whether read access
 * was denied; a denied type simply returns nothing.
 *
 * The native module ships in the app binary and loads when this file is
 * imported: a development client built before
 * `@kingstinct/react-native-healthkit` was added fails at launch and needs a
 * new build. Release builds are safe, because the runtime version follows the
 * native fingerprint.
 */

import type { EnduranceSport } from "@foundry/core";
import {
	isHealthDataAvailable,
	queryQuantitySamples,
	queryWorkoutSamples,
	requestAuthorization,
	WorkoutActivityType,
} from "@kingstinct/react-native-healthkit";
import { Platform } from "react-native";

/** A running or cycling workout as Health stores it, in Foundry's units. */
export type HealthWorkout = {
	uuid: string;
	sport: EnduranceSport;
	/** Epoch ms. */
	start: number;
	end: number;
	durationSeconds: number;
	/** Absent when Health has no distance for it. */
	distanceMeters?: number;
	sourceName: string;
	sourceBundleId: string;
	/** The recording device, e.g. `Watch7,1`. */
	productType?: string;
	indoor?: boolean;
	elevationGainMeters?: number;
	averageHeartRate?: number;
	maxHeartRate?: number;
};

/** One body-mass sample in kilograms. */
export type HealthWeight = {
	uuid: string;
	/** Epoch ms. */
	at: number;
	kg: number;
	/** `HKMetadataKeyTimeZone` when the writer stored one, e.g. `Europe/Amsterdam`. */
	timeZone?: string;
};

const HEART_RATE = "HKQuantityTypeIdentifierHeartRate";
const BODY_MASS = "HKQuantityTypeIdentifierBodyMass";
const WORKOUTS = "HKWorkoutTypeIdentifier";

const SPORTS = new Map<number, EnduranceSport>([
	[WorkoutActivityType.running, "running"],
	[WorkoutActivityType.cycling, "cycling"],
]);

/** Whether this phone can read Health: iOS with the Health store present. */
export function appleHealthAvailable(): boolean {
	if (Platform.OS !== "ios") return false;
	try {
		return isHealthDataAvailable();
	} catch {
		return false;
	}
}

/**
 * Shows the iOS permission sheet for the types Foundry reads. Resolves once
 * the sheet closes; iOS does not tell whether the user allowed anything.
 */
export async function requestAppleHealthRead(): Promise<void> {
	await requestAuthorization({
		toRead: [WORKOUTS, HEART_RATE, BODY_MASS],
	});
}

function metadataNumber(value: unknown): number | undefined {
	if (typeof value === "number" && Number.isFinite(value)) return value;
	if (value && typeof value === "object" && "quantity" in value) {
		const quantity = (value as { quantity: unknown }).quantity;
		if (typeof quantity === "number" && Number.isFinite(quantity))
			return quantity;
	}
	return undefined;
}

/**
 * Running and cycling workouts that started at or after `since`, oldest
 * first. Heart rate is read only for workouts with a distance, because the
 * others cannot be imported.
 */
export async function readHealthWorkouts(
	since: Date,
): Promise<HealthWorkout[]> {
	const proxies = await queryWorkoutSamples({
		limit: 0,
		ascending: true,
		filter: {
			date: { startDate: since },
			OR: [...SPORTS.keys()].map((workoutActivityType) => ({
				workoutActivityType,
			})),
		},
	});
	const workouts: HealthWorkout[] = [];
	for (const proxy of proxies) {
		const sport = SPORTS.get(proxy.workoutActivityType);
		if (!sport) continue;
		const metadata = (proxy.metadata ?? {}) as Record<string, unknown>;
		const distance = proxy.totalDistance?.quantity;
		const workout: HealthWorkout = {
			uuid: proxy.uuid,
			sport,
			start: new Date(proxy.startDate).getTime(),
			end: new Date(proxy.endDate).getTime(),
			durationSeconds: proxy.duration.quantity,
			distanceMeters:
				distance !== undefined && distance > 0 ? distance : undefined,
			sourceName: proxy.sourceRevision.source.name,
			sourceBundleId: proxy.sourceRevision.source.bundleIdentifier,
			productType: proxy.sourceRevision.productType,
			indoor:
				typeof metadata.HKIndoorWorkout === "boolean"
					? metadata.HKIndoorWorkout
					: undefined,
			elevationGainMeters: metadataNumber(metadata.HKElevationAscended),
		};
		if (workout.distanceMeters !== undefined) {
			try {
				const heart = await proxy.getStatistic(HEART_RATE, "count/min");
				workout.averageHeartRate = heart?.averageQuantity?.quantity;
				workout.maxHeartRate = heart?.maximumQuantity?.quantity;
			} catch {
				// No heart rate for this workout; import it without.
			}
		}
		workouts.push(workout);
	}
	return workouts;
}

/** Body-mass samples taken at or after `since`, oldest first, in kg. */
export async function readHealthWeights(since: Date): Promise<HealthWeight[]> {
	const samples = await queryQuantitySamples(BODY_MASS, {
		limit: 0,
		ascending: true,
		unit: "kg",
		filter: { date: { startDate: since } },
	});
	return samples.map((sample) => {
		const timeZone = (sample.metadata as Record<string, unknown> | undefined)
			?.HKTimeZone;
		return {
			uuid: sample.uuid,
			at: new Date(sample.startDate).getTime(),
			kg: sample.quantity,
			timeZone: typeof timeZone === "string" ? timeZone : undefined,
		};
	});
}
