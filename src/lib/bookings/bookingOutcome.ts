// What a booking create or update established (spec 006, F2 / R2). Classified only from the
// verified Backend contract (BookingController::store / update, 2bbd0fa):
//  • 201 → a new booking; 200 on create → the server's existing pending booking for this
//    checkout key ("Booking already exists"); 200 on update → the saved booking. Each needs a
//    `success: true` body whose `data.id` is a positive integer (and, on update, this booking).
//  • 409 ALREADY_BOOKED → the server names the booking this checkout already made.
//  • 409 `requires_override: true` → a conflict a manager can approve.
//  • 403 / 409 / 422 with the controller's JSON shapes → refused before anything was saved (every
//    4xx of store/update is returned before commit or after a rollback).
//  • anything else — timeouts, 5xx (which can follow a commit), other statuses, malformed or
//    contradictory replies — is unknown: the booking may or may not have been saved.

export type BookingReply = { status: number | null; body: unknown };
/** A failed request; null = a non-API throw. */
export type BookingFailure = { status: number; body: unknown } | null;

export type CreateOutcome =
  | { kind: "created"; id: number; referenceNumber: string | null }
  | { kind: "existing"; id: number; referenceNumber: string | null }
  | { kind: "alreadyBooked"; id: number | null; referenceNumber: string | null; message: string | null }
  | { kind: "approvable" }
  | { kind: "refused"; status: number; code: string | null; message: string | null }
  | { kind: "unknown" };

export type UpdateOutcome =
  | { kind: "updated" }
  | { kind: "approvable" }
  | { kind: "refused"; status: number; code: string | null; message: string | null }
  | { kind: "unknown" };

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const positiveId = (v: unknown): number | null =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : null;

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

/** The booking a success body carries, or null when the body proves nothing. */
function successData(body: unknown): { id: number; referenceNumber: string | null } | null {
  if (!isObject(body) || body.success !== true || !isObject(body.data)) return null;
  const id = positiveId(body.data.id);
  return id === null ? null : { id, referenceNumber: text(body.data.reference_number) };
}

/** A create that resolved: 201 new, 200 the existing pending booking, anything else unknown. */
export function classifyCreateReply(reply: BookingReply): CreateOutcome {
  const data = successData(reply.body);
  if (!data) return { kind: "unknown" };
  if (reply.status === 201) return { kind: "created", ...data };
  if (reply.status === 200) return { kind: "existing", ...data };
  return { kind: "unknown" };
}

/** An update that resolved: confirmed only by a 200 that carries this booking. */
export function classifyUpdateReply(reply: BookingReply, bookingId: number): UpdateOutcome {
  const data = successData(reply.body);
  return reply.status === 200 && data && data.id === bookingId
    ? { kind: "updated" }
    : { kind: "unknown" };
}

function refusalOf(failure: BookingFailure):
  | { status: number; body: Record<string, unknown> }
  | null {
  if (!failure || !isObject(failure.body)) return null;
  if (failure.status !== 403 && failure.status !== 409 && failure.status !== 422) return null;
  const body = failure.body;
  const controllerShape = body.success === false && typeof body.message === "string";
  const validationShape = typeof body.message === "string" && isObject(body.errors);
  return controllerShape || validationShape ? { status: failure.status, body } : null;
}

/** A create that failed. */
export function classifyCreateFailure(failure: BookingFailure): CreateOutcome {
  const refusal = refusalOf(failure);
  if (!refusal) return { kind: "unknown" };
  const { status, body } = refusal;
  if (status === 409 && body.requires_override === true) return { kind: "approvable" };
  if (status === 409 && body.code === "ALREADY_BOOKED") {
    return {
      kind: "alreadyBooked",
      id: positiveId(body.booking_id),
      referenceNumber: text(body.reference_number),
      message: text(body.message),
    };
  }
  return { kind: "refused", status, code: text(body.code), message: text(body.message) };
}

/** An update that failed. */
export function classifyUpdateFailure(failure: BookingFailure): UpdateOutcome {
  const refusal = refusalOf(failure);
  if (!refusal) return { kind: "unknown" };
  const { status, body } = refusal;
  if (status === 409 && body.requires_override === true) return { kind: "approvable" };
  return { kind: "refused", status, code: text(body.code), message: text(body.message) };
}

/* ------------------------------------------------------------------ copy -- */

export type Notice = { title: string; message: string };

export const UNKNOWN_CREATE_NOTICE: Notice = {
  title: "Booking status unknown",
  message:
    "The app couldn't confirm whether this booking was saved — it may have been. Check Bookings before creating it again. This attempt didn't start a payment.",
};

export const UNKNOWN_UPDATE_NOTICE: Notice = {
  title: "Changes not confirmed",
  message:
    "The app couldn't confirm whether these changes were saved — they may have been. Reload the booking to check before saving again.",
};

/** What staff are told whenever this attempt started no payment for a booking that exists. */
const NO_PAYMENT_THIS_ATTEMPT =
  "This attempt didn't start a payment. Check the booking's payments before collecting or recording any payment.";

/**
 * The server identified this checkout's existing booking (200 replay or ALREADY_BOOKED, V2): no
 * payment was started by this attempt — nothing is said about the earlier one.
 */
export function existingBookingNotice(referenceNumber: string | null): Notice {
  return {
    title: "Booking already exists",
    message: `${referenceNumber ? `Booking ${referenceNumber}` : "This booking"} already exists.\n\n${NO_PAYMENT_THIS_ATTEMPT}`,
  };
}

/**
 * A new multi-space booking whose reply doesn't confirm every space chosen (V1): the booking
 * exists, its spaces need checking, and no payment was started.
 */
export function createdSpacesUnconfirmedNotice(
  referenceNumber: string | null,
  requested: number,
  heldNames: readonly string[] | null,
): Notice {
  const booking = referenceNumber ? `Booking ${referenceNumber}` : "The booking";
  const what = heldNames
    ? `it holds ${heldNames.join(", ")} instead of the ${requested} spaces chosen`
    : `the app couldn't confirm that all ${requested} spaces were reserved`;
  return {
    title: "Booking saved — check its spaces",
    message: `${booking} was saved, but ${what}. Open it to check its spaces; don't create it again.\n\n${NO_PAYMENT_THIS_ATTEMPT}`,
  };
}

/** A saved edit whose reply doesn't confirm the new space set (V1). */
export function updatedSpacesUnconfirmedNotice(heldNames: readonly string[] | null): Notice {
  return {
    title: "Changes saved — check the spaces",
    message: heldNames
      ? `The booking was saved, but it holds ${heldNames.join(", ")} instead of the spaces chosen. Reload the booking to check before saving again.`
      : "The booking was saved, but the app couldn't confirm its new spaces. Reload the booking to check before saving again.",
  };
}

/** Before another create while earlier ones are unresolved this session. */
export function unresolvedCreatePrompt(attempts: readonly { summary: string; at: number }[]): Notice {
  const latest = attempts[attempts.length - 1];
  const when = latest
    ? new Date(latest.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
    : "";
  const which =
    attempts.length > 1
      ? `${attempts.length} earlier booking attempts (the latest: ${latest.summary} at ${when}) could not be confirmed and may have been saved.`
      : `An earlier booking attempt (${latest?.summary ?? "this session"}) at ${when} could not be confirmed and may have been saved.`;
  return {
    title: "Earlier booking not confirmed",
    message: `${which} Check Bookings before creating another booking.`,
  };
}

/** Before saving a booking whose earlier save is unresolved this session. */
export const UNRESOLVED_UPDATE_PROMPT: Notice = {
  title: "Earlier changes not confirmed",
  message:
    "An earlier save of this booking could not be confirmed and may already be applied. Reload the booking to check before saving again.",
};

/** An approval given for a request that has since changed (F3). */
export const STALE_APPROVAL_NOTICE: Notice = {
  title: "Booking changed",
  message:
    "The booking changed after the conflict was found, so the manager's approval no longer applies. Review it and save again.",
};
