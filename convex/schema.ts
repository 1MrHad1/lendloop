import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * Data model notes
 *
 * Data minimisation is a schema-level decision here, not just a query-level one.
 * The public board needs a tool's name and category and nothing else, so owner
 * identity lives on `tools.ownerId` as an opaque reference into `users` and is
 * never denormalised onto the tool document. A public query therefore cannot
 * leak an owner by accident, because the field is not on the document it reads.
 *
 * We store the Clerk subject (`clerkId`) rather than an email as the join key.
 * Emails change and are themselves personal data; the Clerk subject is a stable
 * opaque identifier. Email is stored once, on the user row, because the overdue
 * reminder workflow needs somewhere to send to.
 */
export default defineSchema({
  users: defineTable({
    clerkId: v.string(),
    email: v.string(),
    name: v.optional(v.string()),
    role: v.union(v.literal("admin"), v.literal("user")),
    trustedLender: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_clerk_id", ["clerkId"])
    .index("by_role", ["role"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: v.union(
      v.literal("power_tools"),
      v.literal("garden"),
      v.literal("kitchen"),
      v.literal("camping"),
      v.literal("automotive"),
      v.literal("other"),
    ),
    condition: v.union(
      v.literal("new"),
      v.literal("good"),
      v.literal("fair"),
      v.literal("worn"),
    ),
    description: v.string(),
    // Derived from loan state, denormalised so the public board is a single
    // index scan instead of a fan-out over loans.
    available: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_category", ["category"])
    .index("by_available", ["available"]),

  loans: defineTable({
    toolId: v.id("tools"),
    borrowerId: v.id("users"),
    lenderId: v.id("users"),
    status: v.union(
      v.literal("requested"),
      v.literal("approved"),
      v.literal("declined"),
      v.literal("returned"),
    ),
    startDate: v.string(), // ISO yyyy-mm-dd
    endDate: v.string(),   // ISO yyyy-mm-dd
    requestedAt: v.number(),
    decidedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
    // Written back by the n8n overdue workflow.
    lastReminderAt: v.optional(v.number()),
    reminderCount: v.number(),
  })
    .index("by_tool", ["toolId"])
    .index("by_borrower", ["borrowerId"])
    .index("by_lender", ["lenderId"])
    .index("by_status", ["status"])
    .index("by_status_and_end", ["status", "endDate"]),

  /**
   * Append-only log of what the automation did, so "Reminder sent 2 days ago"
   * can be rendered per loan and so a failed run is visible in the product and
   * not only in n8n's execution list.
   */
  automationEvents: defineTable({
    loanId: v.id("loans"),
    kind: v.union(
      v.literal("request_notified"),
      v.literal("status_notified"),
      v.literal("reminder_sent"),
      v.literal("reminder_failed"),
    ),
    detail: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_loan", ["loanId"]),

  /**
   * Idempotency ledger. Every inbound write from n8n carries a caller-supplied
   * key; we insert the key first and treat a duplicate as a no-op success.
   * This is what makes n8n's retry policy safe to turn on.
   */
  idempotencyKeys: defineTable({
    key: v.string(),
    scope: v.string(),
    createdAt: v.number(),
  }).index("by_scope_and_key", ["scope", "key"]),
});
