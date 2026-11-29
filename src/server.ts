import { legalRedirect } from "@foundry/core";
import * as Sentry from "@sentry/cloudflare";
import handler from "@tanstack/react-start/server-entry";
import {
	isLocalSentryUrl,
	sentryOptions,
	withoutConsole,
} from "./lib/observability/config";
import { versionResponse } from "./lib/version/version";

const instrumentedHandler = Sentry.withSentry(
	() => ({ ...sentryOptions(), integrations: withoutConsole }),
	{
		async fetch(request: Request, _env: Env, _ctx: ExecutionContext) {
			Sentry.setTag("app", "foundry-web-server");
			const response = await handler.fetch(request);
			// Start may turn a handled SSR error into a response instead of throwing.
			if (response.status >= 500) {
				Sentry.captureMessage("TanStack Start returned a server error", {
					level: "error",
					tags: { status: response.status },
				});
			}
			return response;
		},
	},
);

export default {
	fetch(request: Request, env: Env, ctx: ExecutionContext) {
		// Answered before the app and Sentry: deploy smoke checks and the
		// dashboard poll it, and it must work even when SSR is broken.
		if (
			request.method === "GET" &&
			new URL(request.url).pathname === "/version"
		) {
			return Promise.resolve(versionResponse());
		}
		// The privacy policy and support page moved to appelent.nl (APP-630).
		const legal = legalRedirect(request);
		if (legal) return Promise.resolve(legal);
		// Wrangler inherits production bindings even when serving localhost.
		// Bypass instrumentation before it creates any spans or captures errors.
		if (isLocalSentryUrl(request.url)) return handler.fetch(request);
		return instrumentedHandler.fetch(request, env, ctx);
	},
};
