import type { Auth } from "convex/server";
import type { Doc, Id, TableNames } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { getIdentity } from "./connectedApps";
import { appError } from "./errors";

type AuthCtx = { auth: Auth };

type OwnedTable = {
	[T in TableNames]: "userId" extends keyof Doc<T> ? T : never;
}[TableNames];

/** Every Convex auth check goes through here, so connected-app scopes apply. */
export async function getOptionalUserId(ctx: AuthCtx) {
	return (await getIdentity(ctx))?.subject ?? null;
}

export async function requireUserId(ctx: AuthCtx) {
	const userId = await getOptionalUserId(ctx);
	if (!userId) throw appError("unauthenticated");
	return userId;
}

/**
 * Another account's row reads as missing, so a caller cannot probe which ids
 * exist.
 */
export async function getOwned<T extends OwnedTable>(
	ctx: Pick<QueryCtx, "db">,
	userId: string,
	id: Id<T>,
): Promise<Doc<T> | null> {
	const row = await ctx.db.get(id);
	return row && (row as { userId?: string }).userId === userId ? row : null;
}

export async function requireOwned<T extends OwnedTable>(
	ctx: Pick<QueryCtx, "db">,
	userId: string,
	id: Id<T>,
): Promise<Doc<T>> {
	const row = await getOwned(ctx, userId, id);
	if (!row) throw appError("notFound");
	return row;
}

/**
 * The caller, who must still be the account a device started its work for:
 * a sign-in switch in between fails with `accountChanged`.
 */
export async function requireSubject(ctx: AuthCtx, expectedSubject: string) {
	const userId = await requireUserId(ctx);
	if (userId !== expectedSubject) throw appError("accountChanged");
	return userId;
}

/** Parses TEST_DATA_EMAILS into lowercase entries; blanks are dropped. */
export function parseTestDataEmails(value: string | undefined): string[] {
	return (value ?? "")
		.split(",")
		.map((entry) => entry.trim().toLowerCase())
		.filter((entry) => entry.length > 0);
}

/** Whether `email` is on the list. A missing or blank email never matches. */
export function isTestDataEmail(
	email: string | undefined,
	list: string | undefined,
): boolean {
	const normalized = email?.trim().toLowerCase();
	if (!normalized) return false;
	return parseTestDataEmails(list).includes(normalized);
}

/**
 * The test-data gate (docs/standards/test-data.md): the caller's verified
 * Clerk email is on TEST_DATA_EMAILS. Anything else, signed out included, is
 * off, on every deployment alike.
 */
export async function testDataAllowed(
	ctx: AuthCtx,
	list: string | undefined = process.env.TEST_DATA_EMAILS,
): Promise<boolean> {
	const identity = await getIdentity(ctx);
	if (identity?.emailVerified !== true) return false;
	return isTestDataEmail(identity.email, list);
}
