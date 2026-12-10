import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { requireAdmin, requireUser, AuthError } from "./lib/rbac";

/**
 * Called by the client once after sign-in. We take identity from the verified
 * Clerk token on the context, never from arguments, so a caller cannot claim
 * to be someone else by passing a different id.
 *
 * The first account to register becomes admin. That is a deliberate bootstrap
 * for a take-home; the production note in the README says what replaces it.
 */
export const ensureProfile = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new AuthError("Not signed in.");

    const existing = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();
    if (existing) return existing._id;

    const anyAdmin = await ctx.db
      .query("users")
      .withIndex("by_role", (q) => q.eq("role", "admin"))
      .first();

    return await ctx.db.insert("users", {
      clerkId: identity.subject,
      email: identity.email ?? "",
      name: identity.name ?? undefined,
      role: anyAdmin ? "user" : "admin",
      trustedLender: false,
      createdAt: Date.now(),
    });
  },
});

export const me = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    return await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();
  },
});

/** Admin only: mark a lender as trusted. */
export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const target = await ctx.db.get(args.userId);
    if (!target) throw new AuthError("User not found.");
    await ctx.db.patch(args.userId, { trustedLender: args.trusted });
  },
});

/** Admin only: the people list, for the admin view. */
export const listUsers = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return await ctx.db.query("users").collect();
  },
});

export const requireSelf = query({
  args: {},
  handler: async (ctx) => await requireUser(ctx),
});
