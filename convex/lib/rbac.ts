import { QueryCtx, MutationCtx } from "../_generated/server";
import { Doc, Id } from "../_generated/dataModel";

/**
 * Authorisation helpers.
 *
 * Every one of these takes a Convex ctx and throws. They are called at the top
 * of each query/mutation, so the server is the enforcement point. The UI hides
 * buttons as a courtesy; it is not a control. A user who calls the mutation
 * directly from the browser console gets the same answer as a user who clicks.
 */

export class AuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthError";
  }
}

/** Resolve the Clerk identity on the request to our user row, or throw. */
export async function requireUser(
  ctx: QueryCtx | MutationCtx,
): Promise<Doc<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new AuthError("Not signed in.");

  const user = await ctx.db
    .query("users")
    .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
    .unique();

  if (!user) throw new AuthError("No profile for this account.");
  return user;
}

export async function requireAdmin(
  ctx: QueryCtx | MutationCtx,
): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (user.role !== "admin") throw new AuthError("Admin only.");
  return user;
}

/**
 * A tool may be mutated by its owner or by an admin. Returns the tool so the
 * caller does not have to re-read it.
 */
export async function requireToolAccess(
  ctx: QueryCtx | MutationCtx,
  toolId: Id<"tools">,
): Promise<{ user: Doc<"users">; tool: Doc<"tools"> }> {
  const user = await requireUser(ctx);
  const tool = await ctx.db.get(toolId);
  if (!tool) throw new AuthError("Tool not found.");

  const isOwner = tool.ownerId === user._id;
  if (!isOwner && user.role !== "admin") {
    throw new AuthError("You can only act on your own listings.");
  }
  return { user, tool };
}

/**
 * A loan may be read or acted on only by the two parties to it, or an admin.
 * `side` narrows further: approving/declining is the lender's move, and
 * marking returned is allowed from either side of the loan.
 */
export async function requireLoanAccess(
  ctx: QueryCtx | MutationCtx,
  loanId: Id<"loans">,
  side: "lender" | "borrower" | "either",
): Promise<{ user: Doc<"users">; loan: Doc<"loans"> }> {
  const user = await requireUser(ctx);
  const loan = await ctx.db.get(loanId);
  if (!loan) throw new AuthError("Loan not found.");

  if (user.role === "admin") return { user, loan };

  const isLender = loan.lenderId === user._id;
  const isBorrower = loan.borrowerId === user._id;

  if (side === "lender" && !isLender) {
    throw new AuthError("Only the lender can do that.");
  }
  if (side === "borrower" && !isBorrower) {
    throw new AuthError("Only the borrower can do that.");
  }
  if (side === "either" && !isLender && !isBorrower) {
    throw new AuthError("You are not a party to this loan.");
  }
  return { user, loan };
}
