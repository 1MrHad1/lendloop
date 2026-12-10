/**
 * Convex-side signing. The implementation lives in shared/signing.ts so that
 * the public sandbox runs the same code a reviewer is being asked to trust,
 * rather than a second copy of it that could drift.
 */
export {
  sign,
  verify,
  timingSafeEqual,
  reminderIdempotencyKey,
  REPLAY_WINDOW_MS,
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  IDEMPOTENCY_HEADER,
} from "../../shared/signing";
export type { VerifyResult, VerifyReason } from "../../shared/signing";
