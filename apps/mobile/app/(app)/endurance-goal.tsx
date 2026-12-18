import { useLocalSearchParams } from "expo-router";
import { EnduranceGoalScreen } from "../../src/features/training/endurance/endurance-goal-screen";

export default function EnduranceGoalRoute() {
	const { sport, average } = useLocalSearchParams<{
		sport?: string;
		average?: string;
	}>();
	const averageMeters = Number(average);
	return (
		<EnduranceGoalScreen
			sport={sport === "cycling" ? "cycling" : "running"}
			averageMeters={Number.isFinite(averageMeters) ? averageMeters : undefined}
		/>
	);
}

export { TrainingRouteError as ErrorBoundary } from "../../src/features/training/components/training-route-error";
