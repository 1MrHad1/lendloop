import {
  mutation,
  query,
  internalMutation,
  QueryCtx,
} from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { Doc } from "./_generated/dataModel";
import { requireUser, requireLoanAccess, AuthError } from "./lib/rbac";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Borrower creates a request. The lender is derived from the tool, not passed in. */
export const request = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);

    if (!ISO_DATE.test(args.startDate) || !ISO_DATE.test(args.endDate)) {
      throw new Error("Dates must be in YYYY-MM-DD form.");
    }
    if (args.endDate < args.startDate) {
      throw new Error("The end date cannot be before the start date.");
    }

    const tool = await ctx.db.get(args.toolId);
    if (!tool) throw new Error("Tool not found.");
    if (tool.ownerId === user._id) {
      throw new Error("You cannot borrow your own tool.");
    }
    if (!tool.available) {
      throw new Error("That tool is already out on loan.");
    }

    const loanId = await ctx.db.insert("loans", {
      toolId: args.toolId,
      borrowerId: user._id,
      lenderId: tool.ownerId,
      status: "requested",
      startDate: args.startDate,
      endDate: args.endDate,
      requestedAt: Date.now(),
      reminderCount: 0,
    });

    // Fire the outbound notification. Scheduling it rather than awaiting it
    // means a slow or down n8n cannot fail the user's request; the mutation
    // commits and the notification is retried on its own schedule.
    await ctx.scheduler.runAfter(0, internal.notifications.notifyN8n, {
      loanId,
      event: "request_created",
    });

    return loanId;
  },
});

/** Lender (or admin) approves or declines. */
export const decide = mutation({
  args: {
    loanId: v.id("loans"),
    decision: v.union(v.literal("approved"), v.literal("declined")),
  },
  handler: async (ctx, args) => {
    const { loan } = await requireLoanAccess(ctx, args.loanId, "lender");

    if (loan.status !== "requested") {
      throw new Error("This request has already been decided.");
    }

    await ctx.db.patch(args.loanId, {
      status: args.decision,
      decidedAt: Date.now(),
    });

    if (args.decision === "approved") {
      await ctx.db.patch(loan.toolId, { available: false });
    }

    await ctx.scheduler.runAfter(0, internal.notifications.notifyN8n, {
      loanId: args.loanId,
      event: "status_changed",
    });
  },
});

/** Either party may mark a loan returned. */
export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const { loan } = await requireLoanAccess(ctx, args.loanId, "either");

    if (loan.status !== "approved") {
      throw new Error("Only an approved loan can be returned.");
    }

    await ctx.db.patch(args.loanId, {
      status: "returned",
      returnedAt: Date.now(),
    });
    await ctx.db.patch(loan.toolId, { available: true });

    await ctx.scheduler.runAfter(0, internal.notifications.notifyN8n, {
      loanId: args.loanId,
      event: "status_changed",
    });
  },
});

type LoanDoc = Doc<"loans">;

async function decorate(ctx: QueryCtx, loans: LoanDoc[]) {
  return Promise.all(
    loans.map(async (loan) => {
      const tool = await ctx.db.get(loan.toolId);
      const events = await ctx.db
        .query("automationEvents")
        .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
        .order("desc")
        .take(3);
      return {
        ...loan,
        toolName: tool?.name ?? "Removed tool",
        recentAutomation: events.map((e) => ({
          kind: e.kind,
          detail: e.detail,
          createdAt: e.createdAt,
        })),
      };
    }),
  );
}

export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id))
      .order("desc")
      .collect();
    return decorate(ctx, loans);
  },
});

export const incomingRequests = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_lender", (q) => q.eq("lenderId", user._id))
      .order("desc")
      .collect();
    return decorate(ctx, loans);
  },
});

/**
 * Internal only. Called by the signed HTTP endpoint that n8n polls, so it is
 * not reachable from a browser at all.
 */
export const overdueInternal = internalMutation({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const approved = await ctx.db
      .query("loans")
      .withIndex("by_status_and_end", (q) =>
        q.eq("status", "approved").lt("endDate", args.today),
      )
      .collect();

    const out = [];
    for (const loan of approved) {
      const borrower = await ctx.db.get(loan.borrowerId);
      const tool = await ctx.db.get(loan.toolId);
      if (!borrower || !tool) continue;
      // The workflow is handed exactly the fields it needs to send one email
      // and nothing else. No lender details, no description, no internal ids
      // beyond the loan id it must write back against.
      out.push({
        loanId: loan._id,
        borrowerEmail: borrower.email,
        borrowerName: borrower.name ?? "neighbour",
        toolName: tool.name,
        dueDate: loan.endDate,
        reminderCount: loan.reminderCount,
      });
    }
    return out;
  },
});

/**
 * Internal only. The write-back half of the overdue workflow, guarded by an
 * idempotency key so n8n's retries cannot double-count a reminder.
 */
export const recordReminderInternal = internalMutation({
  args: {
    loanId: v.id("loans"),
    idempotencyKey: v.string(),
    outcome: v.union(v.literal("sent"), v.literal("failed")),
    detail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const scope = "reminder";
    const seen = await ctx.db
      .query("idempotencyKeys")
      .withIndex("by_scope_and_key", (q) =>
        q.eq("scope", scope).eq("key", args.idempotencyKey),
      )
      .unique();

    // Already applied. Report success so the caller stops retrying.
    if (seen) return { applied: false };

    await ctx.db.insert("idempotencyKeys", {
      key: args.idempotencyKey,
      scope,
      createdAt: Date.now(),
    });

    const loan = await ctx.db.get(args.loanId);
    if (!loan) throw new AuthError("Loan not found.");

    if (args.outcome === "sent") {
      await ctx.db.patch(args.loanId, {
        lastReminderAt: Date.now(),
        reminderCount: loan.reminderCount + 1,
      });
    }

    await ctx.db.insert("automationEvents", {
      loanId: args.loanId,
      kind: args.outcome === "sent" ? "reminder_sent" : "reminder_failed",
      detail: args.detail,
      createdAt: Date.now(),
    });

    return { applied: true };
  },
});

export const logAutomationEvent = internalMutation({
  args: {
    loanId: v.id("loans"),
    kind: v.union(
      v.literal("request_notified"),
      v.literal("status_notified"),
      v.literal("reminder_sent"),
      v.literal("reminder_failed"),
    ),
    detail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("automationEvents", {
      loanId: args.loanId,
      kind: args.kind,
      detail: args.detail,
      createdAt: Date.now(),
    });
  },
});

export const getLoanForNotification = internalMutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const loan = await ctx.db.get(args.loanId);
    if (!loan) return null;
    const tool = await ctx.db.get(loan.toolId);
    const borrower = await ctx.db.get(loan.borrowerId);
    const lender = await ctx.db.get(loan.lenderId);
    if (!tool || !borrower || !lender) return null;

    // Minimal payload: the recipient depends on the event, so we send both
    // addresses and let the workflow pick, but nothing else about either party.
    return {
      loanId: loan._id,
      status: loan.status,
      toolName: tool.name,
      startDate: loan.startDate,
      endDate: loan.endDate,
      borrowerEmail: borrower.email,
      borrowerName: borrower.name ?? "neighbour",
      lenderEmail: lender.email,
      lenderName: lender.name ?? "neighbour",
    };
  },
});
