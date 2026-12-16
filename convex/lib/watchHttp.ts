/**
 * `/watch/v1/*`: what a paired Apple Watch calls (APP-1179,
 * `docs/contracts/watch-api.md`). Routed in `http.ts`.
 *
 * The key is hashed here and only the hash goes further: it is in no function
 * argument, table or log.
 */
import { isAppErrorCode, SET_TYPES, type SetType } from "@foundry/core";
import { ConvexError, type Infer } from "convex/values";
import { internal } from "../_generated/api";
import { type ActionCtx, httpAction } from "../_generated/server";
import type { watchChangeValidator } from "../watchChanges";
import { bearerKey, hashWatchKey } from "./watchKeys";
import { MAX_CHANGES } from "./watchRateLimits";

/** Far above fifty changes; a bigger body is not an outbox, and is not parsed. */
const MAX_BODY_BYTES = 64 * 1024;
/** Room for the shipped catalog's exercise ids, the longest 75 characters. */
const MAX_ID = 128;

type WatchChange = Infer<typeof watchChangeValidator>;

const MESSAGES = {
	"not-signed-in": "This watch is not paired.",
	"rate-limited": "Too many requests; try again later.",
	"bad-request": "The request is malformed.",
	failed: "Something went wrong; send it again.",
	"not-found": "It does not exist.",
	"session-ended": "The session has ended.",
	"active-session-exists": "Another session is running.",
	"empty-session": "Nothing is logged in this session.",
	conflict: "This key was used for another change.",
	invalid: "A value is out of range.",
} as const;
type RefusalCode = keyof typeof MESSAGES;

function refusal(code: RefusalCode) {
	return { kind: `watch:${code}`, message: MESSAGES[code] };
}

function json(status: number, body: unknown, headers: HeadersInit = {}) {
	return new Response(JSON.stringify(body), {
		status,
		headers: {
			"content-type": "application/json; charset=utf-8",
			"cache-control": "no-store",
			...headers,
		},
	});
}

const notSignedIn = () =>
	json(401, refusal("not-signed-in"), { "www-authenticate": "Bearer" });

/** The hash of the request's key once the watch is let in, or the refusal. */
async function admitted(
	ctx: ActionCtx,
	request: Request,
	changes?: number,
): Promise<{ keyHash: string } | { refusal: Response }> {
	const key = bearerKey(request.headers.get("authorization"));
	if (!key) return { refusal: notSignedIn() };
	const keyHash = await hashWatchKey(key);
	const answer = await ctx.runMutation(internal.watch.admit, {
		keyHash,
		changes,
	});
	if (answer.ok) return { keyHash };
	if (answer.reason === "rate-limited")
		return {
			refusal: json(429, refusal("rate-limited"), {
				"retry-after": String(
					Math.max(1, Math.ceil(answer.retryAfterMs / 1000)),
				),
			}),
		};
	return { refusal: notSignedIn() };
}

/** One read: `home`, `session` or `routines`. */
export const read = (module: "home" | "session" | "routines") =>
	httpAction(async (ctx, request) => {
		const entry = await admitted(ctx, request);
		if ("refusal" in entry) return entry.refusal;
		const params = new URL(request.url).searchParams;
		const date = params.get("date") ?? undefined;
		const offset = params.get("utcOffsetMinutes");
		const utcOffsetMinutes = offset === null ? undefined : Number(offset);
		if (
			offset?.trim() === "" ||
			(utcOffsetMinutes !== undefined && !Number.isInteger(utcOffsetMinutes))
		)
			return json(400, refusal("bad-request"));
		const answer = await ctx.runQuery(internal.watchReads[module], {
			keyHash: entry.keyHash,
			date,
			utcOffsetMinutes,
			now: Date.now(),
		});
		if (answer.ok) return json(200, answer.data);
		return answer.reason === "bad-request"
			? json(400, refusal("bad-request"))
			: notSignedIn();
	});

/** The watch's outbox, in the order it was made. */
export const changes = httpAction(async (ctx, request) => {
	// Nothing is read from a caller that did not even bring a key.
	if (!bearerKey(request.headers.get("authorization"))) return notSignedIn();
	const length = Number(request.headers.get("content-length") ?? 0);
	const bytes = length > MAX_BODY_BYTES ? null : await request.arrayBuffer();
	if (!bytes || bytes.byteLength > MAX_BODY_BYTES)
		return json(413, refusal("bad-request"));
	const body = new TextDecoder().decode(bytes);
	const sent = parseBody(body);
	const entry = await admitted(ctx, request, sent?.length);
	if ("refusal" in entry) return entry.refusal;
	if (!sent) return json(400, refusal("bad-request"));

	const results: unknown[] = [];
	for (const each of sent) {
		const parsed = parseChange(each);
		if (!parsed) {
			const key =
				isRecord(each) && typeof each.key === "string" ? each.key : null;
			results.push({ key, ok: false, ...refusal("bad-request") });
			continue;
		}
		const { key, change } = parsed;
		try {
			const answer = await ctx.runMutation(internal.watchChanges.apply, {
				keyHash: entry.keyHash,
				key,
				change,
			});
			// Revoked half way: the rest goes nowhere either.
			if ("refused" in answer) return notSignedIn();
			if ("notFound" in answer)
				results.push({ key, ok: false, ...refusal("not-found") });
			else results.push({ key, ok: true, ...okFields(change, answer.id) });
		} catch (error) {
			// A coded refusal is final: sending the change again would not help.
			if (error instanceof ConvexError) {
				results.push({ key, ok: false, ...appRefusal(error.data) });
				continue;
			}
			// One bad change must not hold up the rest of the outbox.
			console.error(`watch: ${change.kind} failed`, error);
			results.push({ key, ok: false, ...refusal("failed") });
		}
	}
	return json(200, { version: 1, results });
});

function okFields(change: WatchChange, id: string) {
	switch (change.kind) {
		case "session.start":
		case "session.finish":
			return { sessionId: id };
		case "set.log":
			return { setId: id };
		case "exercise.add":
			return { exerciseId: id };
	}
}

/** A thrown app error as the watch's refusal kind. */
function appRefusal(data: unknown) {
	const { code, field } = (isRecord(data) ? data : {}) as {
		code?: unknown;
		field?: unknown;
	};
	const kind: RefusalCode = !isAppErrorCode(code)
		? "invalid"
		: code === "notFound"
			? "not-found"
			: code === "sessionEnded"
				? "session-ended"
				: code === "activeSessionExists"
					? "active-session-exists"
					: code === "emptySession"
						? "empty-session"
						: code === "operationConflict"
							? "conflict"
							: "invalid";
	return {
		...refusal(kind),
		...(kind === "invalid" && typeof field === "string" ? { field } : {}),
	};
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `{ changes: [...] }` with one to fifty of them, or null. */
function parseBody(body: string): unknown[] | null {
	let value: unknown;
	try {
		value = JSON.parse(body);
	} catch {
		return null;
	}
	if (!isRecord(value) || !Array.isArray(value.changes)) return null;
	const { changes: sent } = value;
	return sent.length >= 1 && sent.length <= MAX_CHANGES ? sent : null;
}

const isId = (value: unknown): value is string =>
	typeof value === "string" && value.length > 0 && value.length <= MAX_ID;
const isNumber = (value: unknown): value is number =>
	typeof value === "number" && Number.isFinite(value);
const optional = <T>(value: unknown, is: (v: unknown) => v is T) =>
	value === undefined || is(value);

function parseChange(
	value: unknown,
): { key: string; change: WatchChange } | null {
	if (!isRecord(value)) return null;
	const { key, kind } = value;
	if (typeof key !== "string" || key.length < 8 || key.length > 64) return null;
	if (kind === "session.start") {
		if (!optional(value.routineId, isId)) return null;
		return {
			key,
			change: {
				kind,
				...(value.routineId === undefined
					? {}
					: { routineId: value.routineId as string }),
			},
		};
	}
	if (!isId(value.sessionId)) return null;
	const sessionId = value.sessionId;
	if (kind === "exercise.add") {
		if (!isId(value.exerciseId)) return null;
		return { key, change: { kind, sessionId, exerciseId: value.exerciseId } };
	}
	if (kind === "session.finish") {
		if (!optional(value.endTime, isNumber)) return null;
		return {
			key,
			change: {
				kind,
				sessionId,
				...(value.endTime === undefined
					? {}
					: { endTime: value.endTime as number }),
			},
		};
	}
	if (kind !== "set.log") return null;
	const {
		exerciseId,
		weight,
		reps,
		plannedReps,
		unit,
		setNumber,
		setType,
		rpe,
		loggedAt,
	} = value;
	if (
		!isId(exerciseId) ||
		!isNumber(weight) ||
		!isNumber(reps) ||
		!optional(plannedReps, isNumber) ||
		(unit !== "kg" && unit !== "lbs") ||
		!optional(setNumber, isNumber) ||
		!optional(rpe, isNumber) ||
		!optional(loggedAt, isNumber) ||
		(setType !== undefined && !SET_TYPES.some((type) => type === setType))
	)
		return null;
	return {
		key,
		change: {
			kind,
			sessionId,
			exerciseId,
			weight,
			reps,
			unit,
			...(setNumber === undefined ? {} : { setNumber: setNumber as number }),
			...(plannedReps === undefined
				? {}
				: { plannedReps: plannedReps as number }),
			...(setType === undefined ? {} : { setType: setType as SetType }),
			...(rpe === undefined ? {} : { rpe: rpe as number }),
			...(loggedAt === undefined ? {} : { loggedAt: loggedAt as number }),
		},
	};
}
