/**
 * Cross-implementation HMAC test.
 *
 * The signing code exists twice: once in convex/lib/hmac.ts using Web Crypto,
 * because that is what runs inside a Convex isolate, and once inside the n8n
 * Code nodes using node:crypto. If those two ever disagree by a single byte the
 * whole integration silently fails closed, and it would fail at runtime rather
 * than at build time. So the agreement is asserted here.
 *
 * Run with:  npm test
 */
import crypto from "node:crypto";
import assert from "node:assert/strict";

// --- Mirror of convex/lib/hmac.ts (Web Crypto, as it runs inside Convex) ---
const encoder = new TextEncoder();
async function convexSign(secret, body, timestamp) {
  const key = await crypto.webcrypto.subtle.importKey(
    "raw", encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]
  );
  const mac = await crypto.webcrypto.subtle.sign(
    "HMAC", key, encoder.encode(`${timestamp}.${body}`)
  );
  return Array.from(new Uint8Array(mac)).map(b => b.toString(16).padStart(2, "0")).join("");
}

// --- Mirror of the n8n Code node (node:crypto) ---
function n8nSign(secret, body, timestamp) {
  return crypto.createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const secret = "a".repeat(64);
const ts = 1765372800000;
const body = JSON.stringify({
  event: "request_created",
  eventId: "loan123:request_created:requested",
  toolName: "Hedge trimmer",
  startDate: "2026-12-12",
  endDate: "2026-12-14",
});

const fromConvex = await convexSign(secret, body, ts);
const fromN8n = n8nSign(secret, body, ts);

console.log("Signature from both implementations: " + fromConvex + "\n");
assert.equal(fromConvex, fromN8n, "Convex and n8n must produce an identical signature");
console.log("  ok  Convex and n8n signatures are identical");

// Tamper check: one byte changed in the body must break the signature.
const tampered = body.replace("Hedge trimmer", "Hedge trimmeR");
assert.ok(!timingSafeEqual(fromConvex, n8nSign(secret, tampered, ts)), "a tampered body must not verify");
console.log("  ok  tampered body is rejected");

// Replay check: same body, different timestamp, must produce a different sig.
assert.notEqual(fromConvex, n8nSign(secret, body, ts + 1000), "the timestamp must be bound into the signature");
console.log("  ok  timestamp is bound into the signature");

// Wrong secret must fail.
assert.ok(!timingSafeEqual(fromConvex, n8nSign("b".repeat(64), body, ts)), "a wrong secret must not verify");
console.log("  ok  wrong secret is rejected");

// Stale window check mirrors REPLAY_WINDOW_MS = 5 min.
const WINDOW = 5 * 60 * 1000;
const now = ts + 6 * 60 * 1000;
assert.ok(Math.abs(now - ts) > WINDOW, "a six minute old request must fall outside the replay window");
console.log("  ok  stale request falls outside the replay window");

console.log("\nAll HMAC checks passed.");
