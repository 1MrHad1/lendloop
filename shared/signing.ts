/**
 * HMAC-SHA256 request signing, shared by the Convex isolate and the browser
 * sandbox. Uses Web Crypto only, which both runtimes have, so there is exactly
 * one implementation of this on our side of the wire.
 *
 * The n8n Code nodes necessarily reimplement it with node:crypto, and
 * tests/hmac.test.mjs asserts the two agree.
 */

const encoder = new TextEncoder();

/** How far out of date a signed request may be before we refuse it. */
export const REPLAY_WINDOW_MS = 5 * 60 * 1000;

export const SIGNATURE_HEADER = "x-lendloop-signature";
export const TIMESTAMP_HEADER = "x-lendloop-timestamp";
export const IDEMPOTENCY_HEADER = "x-lendloop-idempotency-key";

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

/**
 * Signs `${timestamp}.${body}`, not the body alone.
 *
 * Signing the body alone yields a signature that is valid forever, so anyone
 * who captured one request could replay it indefinitely. Binding the timestamp
 * in and refusing anything outside REPLAY_WINDOW_MS gives a captured request a
 * short shelf life.
 */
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
 * Constant-time compare. `a === b` short-circuits on the first differing byte,
 * and that timing difference is enough to recover a signature a byte at a time.
 */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export type VerifyReason = "missing_headers" | "stale" | "bad_signature";
export type VerifyResult = { ok: true } | { ok: false; reason: VerifyReason };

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

/**
 * The idempotency key for a reminder write-back.
 *
 * Derived, never random. A random key would make every retry look like a new
 * reminder, so the count would climb each time the network hiccuped. Derived
 * from the loan and the calendar day, a retry is recognisably the same write.
 */
export function reminderIdempotencyKey(loanId: string, isoDate: string): string {
  return `${loanId}:${isoDate}`;
}
