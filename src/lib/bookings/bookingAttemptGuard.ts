import { createSingleFlight } from "../singleFlight.ts";

// One guard for Manual Booking's creates and Edit Booking's saves (spec 006, F2 / R1 / R5 / V4).
//
//  • Single-flight per operation (`create:manual`, `update:<id>`), owned by the signed-in session —
//    Feature 002's createSingleFlight as its own instance: the lock is synchronous, an older
//    session never blocks a newer one, and an older attempt can't release a newer lock.
//  • Every request whose outcome is unknown is remembered for the session as its own entry: the
//    request's fingerprint (a hash — no customer or payment data) and, for a create, its checkout
//    key. A later, different request never replaces an earlier one's entry, so going back to an
//    earlier request — even after leaving and reopening the screen — reuses ITS key, the one the
//    Backend can recognise. While any entry is open, every attempt needs explicit
//    acknowledgement.
//  • An entry is cleared only by evidence about that request: the same request (same fingerprint
//    and key) confirmed after acknowledgement, or the server naming the booking its key made
//    (200 replay / ALREADY_BOOKED). Another request succeeding, a refusal, another unknown, a new
//    key or a refresh clears nothing.
//  • At most {@link MAX_UNRESOLVED} entries per operation are kept. Past that, a further unknown
//    request isn't added, but the earlier entries — and the acknowledgement they require — stay.
//  • A reply that arrives after the session changed is stale: nothing shown, nothing recorded.
//
// Memory only and per device: it is not durable idempotency. The Backend's own protection is a
// one-day cache of the checkout key (KL-BOOK-025); the session limit is KL-BOOK-026.

const flight = createSingleFlight();

export const MAX_UNRESOLVED = 20;

type Entry = {
  owner: string;
  at: number;
  summary: string;
  fingerprint: string;
  checkoutKey: string | null;
};
const entries = new Map<string, Entry[]>();

export const CREATE_ATTEMPT_KEY = "create:manual";
export const updateAttemptKey = (bookingId: number): string => `update:${bookingId}`;

/** FNV-1a: a short, stable stand-in for a request, so an entry holds no request details. */
export function fingerprintHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export type UnresolvedAttempt = Omit<Entry, "owner">;

const strip = ({ owner: _owner, ...rest }: Entry): UnresolvedAttempt => rest;

/** This session's unresolved attempts for the operation, oldest first. */
export function unresolvedAttemptsFor(owner: string, key: string): UnresolvedAttempt[] {
  return (entries.get(key) ?? []).filter((e) => e.owner === owner).map(strip);
}

/** The unresolved attempt for exactly this request (same fingerprint), or null. */
export function unresolvedAttemptFor(
  owner: string,
  key: string,
  fingerprint: string,
): UnresolvedAttempt | null {
  const hit = (entries.get(key) ?? []).find((e) => e.owner === owner && e.fingerprint === fingerprint);
  return hit ? strip(hit) : null;
}

/** What an attempt's outcome says about the request it carried. */
export type AttemptResolution =
  /** May or may not have been saved. */
  | "unknown"
  /** This request was saved (201 / confirmed update). */
  | "confirmed"
  /** The server named the booking this checkout key already made (200 replay / ALREADY_BOOKED). */
  | "identified"
  /** Refused, needs approval, or otherwise says nothing about an earlier attempt. */
  | "other";

export type AttemptResult<R> =
  | { kind: "done"; result: R }
  | { kind: "blocked" }
  | { kind: "needsAcknowledgement"; attempts: UnresolvedAttempt[] }
  | { kind: "stale" };

export type RunAttemptDeps<R> = {
  owner: string;
  key: string;
  /** {@link fingerprintHash} of the request being sent. */
  fingerprint: string;
  /** The create's checkout key; null for updates. */
  checkoutKey: string | null;
  /** Staff confirmed they checked the earlier unresolved attempts. */
  acknowledged: boolean;
  /** Non-identifying description for the prompt ("2026-12-05 15:00, 2 spaces"). */
  summary: string;
  /** Sends exactly one request and classifies it. Must not throw. */
  perform: () => Promise<R>;
  resolutionOf: (result: R) => AttemptResolution;
  isOwnerCurrent: () => boolean;
  now?: () => number;
};

/** One guarded booking attempt. Never retries. */
export async function runBookingAttempt<R>(deps: RunAttemptDeps<R>): Promise<AttemptResult<R>> {
  const { owner, key } = deps;
  // a new sign-in starts clean: other sessions' entries are dropped
  for (const [k, list] of entries) {
    const mine = list.filter((e) => e.owner === owner);
    if (mine.length === 0) entries.delete(k);
    else if (mine.length !== list.length) entries.set(k, mine);
  }

  const open = unresolvedAttemptsFor(owner, key);
  if (open.length > 0 && !deps.acknowledged) return { kind: "needsAcknowledgement", attempts: open };

  const outcome = await flight.run(key, owner, async (): Promise<AttemptResult<R>> => {
    const result = await deps.perform();
    if (!deps.isOwnerCurrent()) return { kind: "stale" };

    const resolution = deps.resolutionOf(result);
    const list = (entries.get(key) ?? []).filter((e) => e.owner === owner);
    const isThisRequest = (e: Entry) =>
      e.fingerprint === deps.fingerprint && e.checkoutKey === deps.checkoutKey;
    let next = list;
    if (resolution === "unknown") {
      if (!list.some(isThisRequest) && list.length < MAX_UNRESOLVED) {
        next = [
          ...list,
          {
            owner,
            at: (deps.now ?? Date.now)(),
            summary: deps.summary,
            fingerprint: deps.fingerprint,
            checkoutKey: deps.checkoutKey,
          },
        ];
      }
    } else if (resolution === "confirmed" && deps.acknowledged) {
      next = list.filter((e) => !isThisRequest(e));
    } else if (resolution === "identified" && deps.checkoutKey !== null) {
      next = list.filter((e) => e.checkoutKey !== deps.checkoutKey);
    }
    if (next.length > 0) entries.set(key, next);
    else entries.delete(key);
    return { kind: "done", result };
  });

  return outcome ?? { kind: "blocked" };
}

/** Test seam. */
export function resetBookingAttempts(): void {
  entries.clear();
}
