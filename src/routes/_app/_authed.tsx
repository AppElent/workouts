import { createFileRoute, Outlet } from "@tanstack/react-router";
import { WhatsNewNotice } from "#/components/whats-new/WhatsNewNotice";
import { SignedInGate } from "#/lib/auth/SessionGate";

export const Route = createFileRoute("/_app/_authed")({
	component: SignedInOnly,
});

function SignedInOnly() {
	return (
		<SignedInGate>
			<Outlet />
			<WhatsNewNotice />
		</SignedInGate>
	);
}
