/**
 * HMAC-SHA256 request signing, used in both directions.
 *
 *   Convex  -> n8n : we sign the body we send, n8n verifies before acting.
 *   n8n     -> Convex: n8n signs the body it sends, we verify before writing.
 *
 * The signed string is `${timestamp}.${rawBody}`, not the body alone. Signing
 * the body alone would let anyone who captured one request replay it forever.
 * Binding a timestamp into the signature and rejecting anything outside a short
 * window turns a captured request into a request with a short shelf life.
 *
 * Secrets live in environment variables (Convex) and credentials (n8n). They
 * are never in source and never in the exported workflow JSON.
 */

const encoder = new TextEncoder();

/** How far out of date a signed request may be before we refuse it. */
export const REPLAY_WINDOW_MS = 5 * 60 * 1000;

async function importKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Returns the hex signature for `${timestamp}.${body}`. */
export async function sign(
  secret: string,
  body: string,
  timestamp: number,
): Promise<string> {
  const key = await importKey(secret);
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`${timestamp}.${body}`),
  );
  return toHex(mac);
}

/**
 * Constant-time string compare. `a === b` on secrets leaks length and the
 * position of the first differing byte through timing; this does not.
 */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export type VerifyResult =
  | { ok: true }
  | { ok: false; reason: "missing_headers" | "stale" | "bad_signature" };

/** Verify an inbound signed request. Never throws; the caller maps to a status. */
export async function verify(
  secret: string,
  body: string,
  signatureHeader: string | null,
  timestampHeader: string | null,
  now: number = Date.now(),
): Promise<VerifyResult> {
  if (!signatureHeader || !timestampHeader) {
    return { ok: false, reason: "missing_headers" };
  }

  const timestamp = Number(timestampHeader);
  if (!Number.isFinite(timestamp)) {
    return { ok: false, reason: "missing_headers" };
  }

  if (Math.abs(now - timestamp) > REPLAY_WINDOW_MS) {
    return { ok: false, reason: "stale" };
  }

  const expected = await sign(secret, body, timestamp);
  if (!timingSafeEqual(expected, signatureHeader)) {
    return { ok: false, reason: "bad_signature" };
  }
  return { ok: true };
}

export const SIGNATURE_HEADER = "x-lendloop-signature";
export const TIMESTAMP_HEADER = "x-lendloop-timestamp";
export const IDEMPOTENCY_HEADER = "x-lendloop-idempotency-key";
