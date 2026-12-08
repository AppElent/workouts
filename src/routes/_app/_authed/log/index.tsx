import { createFileRoute, redirect } from "@tanstack/react-router";

/** Starting a session moved to the Train hub (APP-1227); old links land there. */
export const Route = createFileRoute("/_app/_authed/log/")({
	beforeLoad: () => {
		throw redirect({ to: "/train", replace: true });
	},
});
