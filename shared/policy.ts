/**
 * Authorisation policy, as pure functions.
 *
 * This module has no Convex imports and no I/O. That is deliberate: the same
 * decisions are made by the server (convex/lib/rbac.ts wraps these and throws)
 * and exercised by the public sandbox, so what a reviewer pokes at in the
 * browser is the code that actually guards the database, not a re-description
 * of it.
 *
 * Keeping policy separate from enforcement also makes it testable without a
 * deployment, which is the only reason the negative cases get tested at all.
 */

export type Role = "admin" | "user";

export interface Actor {
  id: string;
  role: Role;
}

export interface ToolRef {
  ownerId: string;
}

export interface LoanRef {
  lenderId: string;
  borrowerId: string;
  status: "requested" | "approved" | "declined" | "returned";
}

export type Decision = { allowed: true } | { allowed: false; reason: string };

const ALLOW: Decision = { allowed: true };
const deny = (reason: string): Decision => ({ allowed: false, reason });

export function canAdminister(actor: Actor): Decision {
  return actor.role === "admin" ? ALLOW : deny("Admin only.");
}

/** Edit or remove a listing: the owner, or an admin moderating. */
export function canActOnTool(actor: Actor, tool: ToolRef): Decision {
  if (actor.role === "admin") return ALLOW;
  if (tool.ownerId === actor.id) return ALLOW;
  return deny("You can only act on your own listings.");
}

/** Approving or declining is the lender's move alone. */
export function canDecideLoan(actor: Actor, loan: LoanRef): Decision {
  if (actor.role === "admin") return ALLOW;
  if (loan.lenderId !== actor.id) return deny("Only the lender can do that.");
  if (loan.status !== "requested") {
    return deny("This request has already been decided.");
  }
  return ALLOW;
}

/** Either party to the loan may mark it returned. */
export function canMarkReturned(actor: Actor, loan: LoanRef): Decision {
  const party = loan.lenderId === actor.id || loan.borrowerId === actor.id;
  if (actor.role !== "admin" && !party) {
    return deny("You are not a party to this loan.");
  }
  if (loan.status !== "approved") {
    return deny("Only an approved loan can be returned.");
  }
  return ALLOW;
}

/** Reading a loan at all. */
export function canViewLoan(actor: Actor, loan: LoanRef): Decision {
  if (actor.role === "admin") return ALLOW;
  if (loan.lenderId === actor.id || loan.borrowerId === actor.id) return ALLOW;
  return deny("You are not a party to this loan.");
}

/** You cannot borrow from yourself. */
export function canRequestTool(actor: Actor, tool: ToolRef): Decision {
  if (tool.ownerId === actor.id) {
    return deny("You cannot borrow your own tool.");
  }
  return ALLOW;
}

/**
 * The public projection, as a function rather than a convention.
 *
 * Data minimisation written as `return { name, category }` in one query is a
 * habit that the next query can forget. Written here it is a single place to
 * audit, and the type stops a caller widening it by accident.
 */
export interface PublicTool {
  name: string;
  category: string;
}

export function publicProjection(tool: {
  name: string;
  category: string;
  [k: string]: unknown;
}): PublicTool {
  return { name: tool.name, category: tool.category };
}
