import { ProgressViewScreen } from "../../../../src/features/training/progress/progress-view-screen";

export { TrainingRouteError as ErrorBoundary } from "../../../../src/features/training/components/training-route-error";

export default function ProgressCyclingRoute() {
	return <ProgressViewScreen view="cycling" />;
}
