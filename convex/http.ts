import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import {
  verify,
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  IDEMPOTENCY_HEADER,
} from "./lib/hmac";
import { Id } from "./_generated/dataModel";

/**
 * Inbound half of the integration: n8n calls Convex.
 *
 * These endpoints are on the public internet, so every one of them verifies an
 * HMAC signature over `${timestamp}.${rawBody}` before it reads the body for
 * anything else. Unsigned or stale requests never reach the database.
 */

const http = httpRouter();

function unauthorized(reason: string) {
  return new Response(JSON.stringify({ error: reason }), {
    status: 401,
    headers: { "content-type": "application/json" },
  });
}

async function guard(request: Request): Promise<
  { ok: true; raw: string } | { ok: false; response: Response }
> {
  const secret = process.env.N8N_SHARED_SECRET;
  if (!secret) {
    return {
      ok: false,
      response: new Response(
        JSON.stringify({ error: "Server is not configured." }),
        { status: 500, headers: { "content-type": "application/json" } },
      ),
    };
  }

  // Read the body as text once. Verifying over a re-serialised object would
  // be verifying a different string than the sender signed.
  const raw = await request.text();
  const result = await verify(
    secret,
    raw,
    request.headers.get(SIGNATURE_HEADER),
    request.headers.get(TIMESTAMP_HEADER),
  );

  if (!result.ok) return { ok: false, response: unauthorized(result.reason) };
  return { ok: true, raw };
}

/**
 * GET-shaped but POSTed, because the request carries a signed body. The daily
 * n8n schedule calls this to find out who is overdue.
 */
http.route({
  path: "/automation/overdue",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const guarded = await guard(request);
    if (!guarded.ok) return guarded.response;

    let today: string;
    try {
      const parsed = JSON.parse(guarded.raw || "{}");
      today =
        typeof parsed.today === "string"
          ? parsed.today
          : new Date().toISOString().slice(0, 10);
    } catch {
      return new Response(JSON.stringify({ error: "Invalid JSON." }), {
        status: 400,
        headers: { "content-type": "application/json" },
      });
    }

    const overdue = await ctx.runMutation(internal.loans.overdueInternal, {
      today,
    });

    return new Response(JSON.stringify({ today, overdue }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }),
});

/**
 * The write-back. n8n reports whether each reminder was sent, and we record it
 * once. The idempotency key is supplied by the caller and enforced here, so a
 * retried n8n run writes nothing new and still gets a 200.
 */
http.route({
  path: "/automation/reminder-result",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const guarded = await guard(request);
    if (!guarded.ok) return guarded.response;

    const idempotencyKey = request.headers.get(IDEMPOTENCY_HEADER);
    if (!idempotencyKey) {
      return new Response(
        JSON.stringify({ error: "Missing idempotency key." }),
        { status: 400, headers: { "content-type": "application/json" } },
      );
    }

    let body: { loanId?: string; outcome?: string; detail?: string };
    try {
      body = JSON.parse(guarded.raw);
    } catch {
      return new Response(JSON.stringify({ error: "Invalid JSON." }), {
        status: 400,
        headers: { "content-type": "application/json" },
      });
    }

    if (
      !body.loanId ||
      (body.outcome !== "sent" && body.outcome !== "failed")
    ) {
      return new Response(JSON.stringify({ error: "Invalid payload." }), {
        status: 400,
        headers: { "content-type": "application/json" },
      });
    }

    const result = await ctx.runMutation(
      internal.loans.recordReminderInternal,
      {
        loanId: body.loanId as Id<"loans">,
        idempotencyKey,
        outcome: body.outcome,
        detail: body.detail,
      },
    );

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }),
});

export default http;
