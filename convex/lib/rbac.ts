import { QueryCtx, MutationCtx } from "../_generated/server";
import { Doc, Id } from "../_generated/dataModel";
import {
  Actor,
  Decision,
  canActOnTool,
  canAdminister,
  canDecideLoan,
  canMarkReturned,
  canViewLoan,
} from "../../shared/policy";

/**
 * Enforcement.
 *
 * The decisions themselves are in shared/policy.ts as pure functions. This
 * module does the two things that need a server: resolve the caller from the
 * verified Clerk token, and turn a denial into a thrown error.
 *
 * Splitting it this way is what lets the policy be tested, and exercised in
 * the public sandbox, without a deployment. The UI hides buttons as a
 * courtesy; this is the control.
 */

export class AuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthError";
  }
}

function enforce(decision: Decision): void {
  if (!decision.allowed) throw new AuthError(decision.reason);
}

function actorOf(user: Doc<"users">): Actor {
  return { id: user._id, role: user.role };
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
  enforce(canAdminister(actorOf(user)));
  return user;
}

export async function requireToolAccess(
  ctx: QueryCtx | MutationCtx,
  toolId: Id<"tools">,
): Promise<{ user: Doc<"users">; tool: Doc<"tools"> }> {
  const user = await requireUser(ctx);
  const tool = await ctx.db.get(toolId);
  if (!tool) throw new AuthError("Tool not found.");

  enforce(canActOnTool(actorOf(user), { ownerId: tool.ownerId }));
  return { user, tool };
}

export async function requireLoanAccess(
  ctx: QueryCtx | MutationCtx,
  loanId: Id<"loans">,
  side: "lender" | "borrower" | "either",
): Promise<{ user: Doc<"users">; loan: Doc<"loans"> }> {
  const user = await requireUser(ctx);
  const loan = await ctx.db.get(loanId);
  if (!loan) throw new AuthError("Loan not found.");

  const actor = actorOf(user);
  const ref = {
    lenderId: loan.lenderId as string,
    borrowerId: loan.borrowerId as string,
    status: loan.status,
  };

  // `side` selects which policy applies. Note that each policy also checks the
  // loan's status, so "the right person at the wrong time" is refused by the
  // same call that refuses "the wrong person".
  if (side === "lender") {
    enforce(canDecideLoan(actor, ref));
  } else if (side === "either") {
    enforce(canMarkReturned(actor, ref));
  } else {
    enforce(canViewLoan(actor, ref));
    if (actor.role !== "admin" && ref.borrowerId !== actor.id) {
      throw new AuthError("Only the borrower can do that.");
    }
  }

  return { user, loan };
}
