"use node";

import { internalAction } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { sign, SIGNATURE_HEADER, TIMESTAMP_HEADER } from "./lib/hmac";

/**
 * Outbound half of the integration: Convex calls the n8n webhook.
 *
 * Three things make this safe to retry:
 *   1. The payload is signed, so n8n can tell a real call from a forged one.
 *   2. We send an event id that n8n uses as its own dedupe key.
 *   3. Failure is logged into automationEvents, so a silent failure is
 *      visible inside the product and not only in n8n's execution list.
 */
export const notifyN8n = internalAction({
  args: {
    loanId: v.id("loans"),
    event: v.union(v.literal("request_created"), v.literal("status_changed")),
  },
  handler: async (ctx, args) => {
    const webhookUrl = process.env.N8N_WEBHOOK_URL;
    const secret = process.env.N8N_SHARED_SECRET;

    if (!webhookUrl || !secret) {
      // Missing configuration is a deployment error, not a user error. Record
      // it against the loan so it surfaces, then stop.
      await ctx.runMutation(internal.loans.logAutomationEvent, {
        loanId: args.loanId,
        kind: "reminder_failed",
        detail: "N8N_WEBHOOK_URL or N8N_SHARED_SECRET is not set.",
      });
      return;
    }

    const loan = await ctx.runMutation(
      internal.loans.getLoanForNotification,
      { loanId: args.loanId },
    );
    if (!loan) return;

    const payload = {
      event: args.event,
      // Stable per loan and status, so a retry of the same transition is
      // recognisable as the same event rather than a new one.
      eventId: `${args.loanId}:${args.event}:${loan.status}`,
      ...loan,
    };

    const body = JSON.stringify(payload);
    const timestamp = Date.now();
    const signature = await sign(secret, body, timestamp);

    const maxAttempts = 3;
    let lastError = "";

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const res = await fetch(webhookUrl, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            [SIGNATURE_HEADER]: signature,
            [TIMESTAMP_HEADER]: String(timestamp),
          },
          body,
        });

        if (res.ok) {
          await ctx.runMutation(internal.loans.logAutomationEvent, {
            loanId: args.loanId,
            kind:
              args.event === "request_created"
                ? "request_notified"
                : "status_notified",
            detail: `Delivered on attempt ${attempt}.`,
          });
          return;
        }
        lastError = `n8n responded ${res.status}`;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }

      // Exponential backoff. Note the signature is NOT regenerated between
      // attempts: the same timestamp is replayed on purpose so n8n sees one
      // logical event, and the replay window is wide enough to cover the
      // whole retry sequence.
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 2 ** attempt * 500));
      }
    }

    await ctx.runMutation(internal.loans.logAutomationEvent, {
      loanId: args.loanId,
      kind: "reminder_failed",
      detail: `Notification failed after ${maxAttempts} attempts: ${lastError}`,
    });
  },
});
