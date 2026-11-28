// @vitest-environment jsdom
/**
 * The way back from a password reset's second factor: the real routes in a
 * memory router with Clerk mocked (APP-889).
 */

import {
	createMemoryHistory,
	createRootRoute,
	createRouter,
	Outlet,
	RouterProvider,
} from "@tanstack/react-router";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

// Core 3 methods resolve to `{ error }` and update the resource in place.
function ok(update: Record<string, unknown> = {}) {
	return async () => {
		Object.assign(signIn, update);
		return { error: null };
	};
}
const signIn: Record<string, unknown> = {
	status: "needs_identifier",
	supportedSecondFactors: [],
	secondFactorVerification: { strategy: null, status: null, expireAt: null },
	create: vi.fn(ok({ status: "needs_first_factor" })),
	resetPasswordEmailCode: {
		sendCode: vi.fn(ok()),
		verifyCode: vi.fn(ok({ status: "needs_new_password" })),
		submitPassword: vi.fn(
			ok({
				status: "needs_second_factor",
				supportedSecondFactors: [{ strategy: "totp" }],
			}),
		),
	},
	reset: vi.fn(ok({ status: "needs_identifier" })),
};
vi.mock("@clerk/react", () => ({
	useSignIn: () => ({ signIn }),
	useAuth: () => ({ isLoaded: true, isSignedIn: false }),
}));

import { LocaleProvider } from "#/lib/i18n";
import { Route as ForgotPasswordRoute } from "#/routes/forgot-password";
import { Route as SignInRoute } from "#/routes/sign-in";

afterEach(cleanup);

it("lands on sign-in with focus on the email field", async () => {
	const rootRoute = createRootRoute({
		component: () => (
			<LocaleProvider initialLocale="en">
				<Outlet />
			</LocaleProvider>
		),
	});
	const router = createRouter({
		routeTree: rootRoute.addChildren([
			SignInRoute.update({
				id: "/sign-in",
				path: "/sign-in",
				getParentRoute: () => rootRoute,
			} as never),
			ForgotPasswordRoute.update({
				id: "/forgot-password",
				path: "/forgot-password",
				getParentRoute: () => rootRoute,
			} as never),
		]),
		history: createMemoryHistory({
			initialEntries: ["/forgot-password?redirect=%2Fjoin%2Ftok-1"],
		}),
	});
	await act(async () => {
		render(<RouterProvider router={router} />);
		await router.load();
	});

	fireEvent.change(screen.getByLabelText("Email"), {
		target: { value: "a@b.com" },
	});
	fireEvent.click(screen.getByRole("button", { name: "Send code" }));
	fireEvent.change(await screen.findByLabelText("Code"), {
		target: { value: "123456" },
	});
	fireEvent.change(screen.getByLabelText("New password"), {
		target: { value: "new-password-1" },
	});
	fireEvent.click(screen.getByRole("button", { name: "Reset password" }));
	await screen.findByText("Verify it's you");

	await act(async () => {
		fireEvent.click(screen.getByRole("button", { name: "Back to sign in" }));
	});
	await vi.waitFor(() =>
		expect(router.history.location.pathname).toBe("/sign-in"),
	);
	expect(router.history.location.search).toBe("?redirect=%2Fjoin%2Ftok-1");
	await vi.waitFor(() =>
		expect(document.activeElement).toBe(screen.getByLabelText("Email")),
	);
	// Used up: the state survives a reload, which must not take focus again.
	expect(router.history.location.state.focusSignIn).toBeUndefined();
});
