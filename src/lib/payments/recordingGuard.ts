import { createSingleFlight } from "../singleFlight.ts";
import {
  addsNewPayment,
  classifyRecordingFailure,
  classifyRecordingReply,
  type ExpectedRecording,
  type RecordablePayable,
  type RecordingFailure,
  type RecordingOutcome,
  type RecordingReply,
} from "./recordingOutcome.ts";

/**
 * The one guard every counter-payment flow records through (spec 005, F3).
 *
 *  • Single-flight per booking/order across all six entry points, owned by the
 *    session that started it — Feature 002's createSingleFlight, as its own
 *    instance (the refund and restore guards are separate and untouched): the
 *    lock is taken synchronously, an older session never blocks a newer one,
 *    and an older attempt settling late can't release a newer lock.
 *  • An unknown outcome marks the record for the rest of the session. A later
 *    attempt on it is refused until staff explicitly acknowledge that the
 *    earlier payment may already be recorded. The mark is advisory: it never
 *    claims the earlier payment was reconciled, so nothing about the earlier
 *    attempt clears it — not a refresh (failed, unchanged or showing a matching
 *    payment), not the acknowledgement itself, not a later rejection, duplicate
 *    refusal, matching-payment reply or unknown (which keeps the original
 *    mark). It is dropped only once staff, having acknowledged it, record a
 *    NEW payment that the server confirms — the warning has then done its job
 *    (the same rule as Feature 002's refund warning).
 *  • A reply that lands after the session changed is "stale": nothing shown,
 *    nothing recorded here.
 *
 * Memory only, never persisted, and it never holds a receipt number. It is
 * client-side protection for one device and one session — the Backend's own
 * concurrency and idempotency limits are unchanged.
 */

const flight = createSingleFlight();

type Mark = { owner: string; amount: number; at: number };
const marks = new Map<string, Mark>();

export type GuardedOutcome =
  | RecordingOutcome
  | { kind: "blocked" }
  | { kind: "needsAcknowledgement"; amount: number }
  | { kind: "stale" };

/** `booking:5` and `ticket_order:5` never collide. Null for an id that isn't a positive integer. */
export function recordKey(payableType: RecordablePayable, payableId: number): string | null {
  return Number.isSafeInteger(payableId) && payableId > 0 ? `${payableType}:${payableId}` : null;
}

/** The unconfirmed attempt on this record for this session, or null. */
export function unconfirmedRecordingFor(
  owner: string,
  key: string,
): { amount: number; at: number } | null {
  const mark = marks.get(key);
  return mark && mark.owner === owner ? { amount: mark.amount, at: mark.at } : null;
}

/** Drops every other session's marks (a new sign-in starts clean). */
function pruneOtherOwners(owner: string): void {
  for (const [key, mark] of marks) {
    if (mark.owner !== owner) marks.delete(key);
  }
}

export type RecordWithGuardDeps = {
  /** The session that starts the attempt (the signed-in token). */
  owner: string;
  key: string;
  expected: ExpectedRecording;
  /** Staff confirmed they verified an earlier unconfirmed attempt on this record. */
  acknowledgedUnconfirmed?: boolean;
  /** Sends exactly one POST /api/payments and resolves its status and body. */
  send: () => Promise<RecordingReply>;
  describeError: (err: unknown) => RecordingFailure;
  /** Whether `owner` is still the signed-in session. */
  isOwnerCurrent: () => boolean;
  now?: () => number;
};

/** One guarded recording attempt. Never throws; never retries. */
export async function recordWithGuard(deps: RecordWithGuardDeps): Promise<GuardedOutcome> {
  const { owner, key } = deps;
  pruneOtherOwners(owner);

  const mark = unconfirmedRecordingFor(owner, key);
  if (mark && !deps.acknowledgedUnconfirmed) {
    return { kind: "needsAcknowledgement", amount: mark.amount };
  }

  const result = await flight.run(key, owner, async (): Promise<GuardedOutcome> => {
    let outcome: RecordingOutcome;
    try {
      outcome = classifyRecordingReply(await deps.send(), deps.expected);
    } catch (err) {
      outcome = classifyRecordingFailure(deps.describeError(err));
    }
    if (!deps.isOwnerCurrent()) return { kind: "stale" };

    const current = marks.get(key);
    const ownMark = current && current.owner === owner ? current : null;
    if (outcome.kind === "unknown") {
      // A later unknown keeps the original mark (the earliest unresolved attempt).
      if (!ownMark) {
        marks.set(key, { owner, amount: deps.expected.amount, at: (deps.now ?? Date.now)() });
      }
    } else if (ownMark && deps.acknowledgedUnconfirmed && addsNewPayment(outcome)) {
      marks.delete(key);
    }
    return outcome;
  });

  return result ?? { kind: "blocked" };
}

/**
 * A booking or order created moments ago (Create Booking, Manual Booking, a
 * bulk order) has no earlier attempt and no other entry point yet, so a guard
 * refusal there means only one thing: nothing was sent, nothing recorded.
 */
export function createdRecordingOutcome(
  outcome: Exclude<GuardedOutcome, { kind: "stale" }>,
): RecordingOutcome {
  if (outcome.kind === "blocked") {
    return {
      kind: "rejected",
      reason: "Another payment for this record was already being recorded, so this one was not sent.",
    };
  }
  if (outcome.kind === "needsAcknowledgement") {
    return {
      kind: "rejected",
      reason: "An earlier payment on this record could not be confirmed, so this one was not sent.",
    };
  }
  return outcome;
}

/** Test seam: forget every mark. (The lock instance releases itself.) */
export function resetRecordingGuard(): void {
  marks.clear();
}
