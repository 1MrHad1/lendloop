import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { requireUser, requireAdmin, requireToolAccess } from "./lib/rbac";
import { publicProjection } from "../shared/policy";

const categoryValidator = v.union(
  v.literal("power_tools"),
  v.literal("garden"),
  v.literal("kitchen"),
  v.literal("camping"),
  v.literal("automotive"),
  v.literal("other"),
);

const conditionValidator = v.union(
  v.literal("new"),
  v.literal("good"),
  v.literal("fair"),
  v.literal("worn"),
);

/**
 * PUBLIC. No auth, and deliberately the narrowest projection in the codebase:
 * name and category only. No owner, no description, no condition, no ids that
 * could be fed back into an authenticated query. This is the one function an
 * unauthenticated visitor can reach, so it is the one that gets the hardest
 * look.
 */
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_available", (q) => q.eq("available", true))
      .take(100);

    // The projection is a shared function, not a convention repeated here.
    // One place to audit, and the return type stops a future caller widening it.
    return tools.map(publicProjection);
  },
});

/** Signed-in board: full tool cards, optionally filtered by category. */
export const listForMembers = query({
  args: { category: v.optional(categoryValidator) },
  handler: async (ctx, args) => {
    await requireUser(ctx);

    const tools = args.category
      ? await ctx.db
          .query("tools")
          .withIndex("by_category", (q) => q.eq("category", args.category!))
          .collect()
      : await ctx.db.query("tools").collect();

    const owners = new Map<string, { name?: string; trustedLender: boolean }>();
    for (const tool of tools) {
      if (owners.has(tool.ownerId)) continue;
      const owner = await ctx.db.get(tool.ownerId);
      if (owner) {
        // Name and trust badge only. A member does not need a neighbour's
        // email address to decide whether to ask for a hedge trimmer.
        owners.set(tool.ownerId, {
          name: owner.name,
          trustedLender: owner.trustedLender,
        });
      }
    }

    return tools.map((t) => ({
      _id: t._id,
      name: t.name,
      category: t.category,
      condition: t.condition,
      description: t.description,
      available: t.available,
      ownerId: t.ownerId,
      ownerName: owners.get(t.ownerId)?.name ?? "A neighbour",
      ownerTrusted: owners.get(t.ownerId)?.trustedLender ?? false,
    }));
  },
});

export const myListings = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    return await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .collect();
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);

    const name = args.name.trim();
    const description = args.description.trim();
    if (name.length < 2 || name.length > 80) {
      throw new Error("Name must be between 2 and 80 characters.");
    }
    if (description.length > 500) {
      throw new Error("Description must be 500 characters or fewer.");
    }

    return await ctx.db.insert("tools", {
      // Ownership comes from the verified token, never from an argument.
      ownerId: user._id,
      name,
      category: args.category,
      condition: args.condition,
      description,
      available: true,
      createdAt: Date.now(),
    });
  },
});

export const update = mutation({
  args: {
    toolId: v.id("tools"),
    name: v.optional(v.string()),
    category: v.optional(categoryValidator),
    condition: v.optional(conditionValidator),
    description: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { toolId, ...patch } = args;
    await requireToolAccess(ctx, toolId);

    const clean: Record<string, unknown> = {};
    if (patch.name !== undefined) clean.name = patch.name.trim();
    if (patch.category !== undefined) clean.category = patch.category;
    if (patch.condition !== undefined) clean.condition = patch.condition;
    if (patch.description !== undefined) {
      clean.description = patch.description.trim();
    }
    await ctx.db.patch(toolId, clean);
  },
});

/** Owner or admin. An admin removing a listing is the moderation path. */
export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, args) => {
    await requireToolAccess(ctx, args.toolId);

    const openLoans = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", args.toolId))
      .collect();

    const active = openLoans.filter(
      (l) => l.status === "requested" || l.status === "approved",
    );
    if (active.length > 0) {
      throw new Error("Resolve open requests before removing this listing.");
    }
    await ctx.db.delete(args.toolId);
  },
});

/** Admin view: every loan in the system. */
export const allLoansForAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return await ctx.db.query("loans").order("desc").take(200);
  },
});
