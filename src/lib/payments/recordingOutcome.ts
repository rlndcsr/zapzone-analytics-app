/**
 * What a POST /api/payments attempt established (spec 005 "Recording
 * Outcomes"). The six counter-payment flows record money that was ALREADY
 * collected at the counter, so a record that is missing or unconfirmed never
 * means the money was not taken — no copy here says "failed", "declined" or
 * "not charged", and none suggests repeating a checkout.
 *
 * Classification is deliberately conservative (Backend 2bbd0fa,
 * PaymentController::store):
 *  • recorded — only a reply that matches the verified 201/200 success body
 *    and agrees with what was sent (F1);
 *  • rejected / duplicate — only status + body shapes the Backend returns
 *    BEFORE it writes anything (F2);
 *  • unknown — everything else, including a garbled success.
 */

export type RecordablePayable = "booking" | "ticket_order";

/** What was sent — held for one call only, never stored. */
export type ExpectedRecording = {
  payableType: RecordablePayable;
  payableId: number;
  amount: number;
  method: "in-store";
  /** The receipt number sent, or null when none was. */
  receipt: string | null;
};

/** A failed request as the classifier sees it; null = a non-API throw. */
export type RecordingFailure = { status: number; body: unknown } | null;

/**
 * A request that resolved: its HTTP status (null when the wrapper couldn't
 * report it) and parsed body. POST /api/payments answers 201 for a payment it
 * created and 200 for an identical one it already had (PaymentController::store
 * L227–230 / L402–406, unchanged since at least 5ef2c4c).
 */
export type RecordingReply = { status: number | null; body: unknown };

export type RecordingOutcome =
  | {
      kind: "recorded";
      paymentId: number;
      /** The server's "matching payment already exists" reply: nothing new was added. */
      matchedExisting: boolean;
      /** A receipt was sent but the saved payment carries none (an unmigrated server). */
      receiptNotSaved: boolean;
    }
  | { kind: "rejected"; reason: string | null }
  | { kind: "duplicate"; reason: string | null }
  | { kind: "unknown" };

/** The Backend's messages for its two success replies — used only to spot a contradiction. */
const MATCHING_PAYMENT_MESSAGE = "Payment already exists";
const CREATED_PAYMENT_MESSAGE = "Payment created successfully";

export const MATCHING_PAYMENT_COPY =
  "A matching payment already exists. No new payment was added.";

export const RECEIPT_NOT_SAVED_COPY =
  "The payment is recorded, but its receipt number wasn't saved with it. Don't record the payment again to add the receipt number.";

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const present = (v: unknown) => v !== undefined && v !== null;

/** A positive safe integer from a number or a string of digits; otherwise null. */
function positiveInt(v: unknown): number | null {
  const n =
    typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** A finite number from a number or numeric string (amount is cast decimal:2 → "40.00"). */
function finiteNumber(v: unknown): number | null {
  const n =
    typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

/** The receipt as MySQL's utf8mb4_unicode_ci compares it: trimmed, case-insensitive. */
const receiptKey = (v: string) => v.trim().toLowerCase();

/**
 * F1 — a request that resolved: recorded only when the reply proves it.
 *
 * New vs matching-existing comes from the HTTP status (201 / 200), never from
 * the message: a reworded message can't turn an existing payment into a "new"
 * one that Process Payment would add to the booking again. Any other or missing
 * status is unknown, and so is a message that contradicts its status.
 */
export function classifyRecordingReply(
  reply: RecordingReply,
  expected: ExpectedRecording,
): RecordingOutcome {
  const unknown: RecordingOutcome = { kind: "unknown" };
  const { status, body } = reply;
  if (status !== 200 && status !== 201) return unknown;
  if (!isObject(body) || body.success !== true || !isObject(body.data)) return unknown;
  if (status === 201 && body.message === MATCHING_PAYMENT_MESSAGE) return unknown;
  if (status === 200 && body.message === CREATED_PAYMENT_MESSAGE) return unknown;
  const data = body.data;

  const paymentId = positiveInt(data.id);
  if (paymentId === null) return unknown;

  // Identity the server echoed must be the operation that was sent.
  if (present(data.payable_type) && data.payable_type !== expected.payableType) return unknown;
  if (present(data.payable_id) && positiveInt(data.payable_id) !== expected.payableId) {
    return unknown;
  }
  if (present(data.amount)) {
    const amount = finiteNumber(data.amount);
    if (amount === null || Math.abs(amount - expected.amount) >= 0.005) return unknown;
  }
  if (present(data.method) && data.method !== expected.method) return unknown;
  if (present(data.status) && data.status !== "completed") return unknown;

  const saved =
    typeof data.external_reference === "string" && data.external_reference.trim() !== ""
      ? data.external_reference
      : null;
  if (saved !== null) {
    if (expected.receipt === null) return unknown;
    if (receiptKey(saved) !== receiptKey(expected.receipt)) return unknown;
  } else if (present(data.external_reference) && typeof data.external_reference !== "string") {
    return unknown;
  }

  return {
    kind: "recorded",
    paymentId,
    matchedExisting: status === 200,
    receiptNotSaved: expected.receipt !== null && saved === null,
  };
}

/**
 * Whether this attempt confirmed a NEW payment — the only case in which Process
 * Payment's booking update may add the amount to what the booking has paid.
 * A matching existing payment, a rejection and an unknown outcome never do.
 */
export function addsNewPayment(outcome: RecordingOutcome): boolean {
  return outcome.kind === "recorded" && !outcome.matchedExisting;
}

const reasonOf = (body: Record<string, unknown>) =>
  typeof body.message === "string" && body.message.trim() ? body.message : null;

/** F2 — a request that failed: a rejection only when the Backend provably refused before writing. */
export function classifyRecordingFailure(failure: RecordingFailure): RecordingOutcome {
  if (failure === null || !isObject(failure.body)) return { kind: "unknown" };
  const { status, body } = failure;

  // PaymentController L253–266 — before Payment::create.
  if (status === 409 && body.error_code === "DUPLICATE_RECEIPT") {
    return { kind: "duplicate", reason: reasonOf(body) };
  }
  // EnsureStaff / denyForeignRecord / guardCompanyAccess — all `{success:false, message}`.
  if (status === 403 && body.success === false && typeof body.message === "string") {
    return { kind: "rejected", reason: reasonOf(body) };
  }
  // Laravel validation (default renderer) — `{message, errors:{field:[…]}}`.
  if (
    status === 422 &&
    typeof body.message === "string" &&
    isObject(body.errors) &&
    Object.keys(body.errors).length > 0
  ) {
    return { kind: "rejected", reason: reasonOf(body) };
  }
  return { kind: "unknown" };
}

/* ------------------------------------------------------------------ copy -- */

export type RecordSubject = "booking" | "order";
export type Notice = { title: string; message: string };

const possessive = (subject: RecordSubject) => (subject === "booking" ? "booking's" : "order's");

/**
 * The notice for a standalone recording (Process Payment, check-in, order
 * details) that did not end in a plain recorded payment. Null for a recorded
 * payment that wasn't a match — the screen keeps its own success copy and adds
 * {@link recordedNote}.
 */
export function recordingNotice(outcome: RecordingOutcome, subject: RecordSubject): Notice | null {
  switch (outcome.kind) {
    case "recorded":
      return outcome.matchedExisting
        ? { title: "Already recorded", message: MATCHING_PAYMENT_COPY }
        : null;
    case "rejected":
      return {
        title: "Payment not recorded",
        message: `${outcome.reason ?? "The server refused this payment."}\n\nThis payment was not added. The money you collected is not affected.`,
      };
    case "duplicate":
      return {
        title: "Receipt already recorded",
        message: `${outcome.reason ?? "This receipt number is already recorded on this " + subject + "."}\n\nThis payment was not added. Check the ${possessive(subject)} payments to confirm the earlier payment with this receipt before recording anything else.`,
      };
    case "unknown":
      return {
        title: "Payment status unknown",
        message: `The app couldn't confirm whether this payment was recorded. Check the ${possessive(subject)} payments before recording it again — it may already be there.`,
      };
  }
}

/** The extra line for a recorded payment's success copy, or null. */
export function recordedNote(outcome: RecordingOutcome): string | null {
  if (outcome.kind !== "recorded") return null;
  if (outcome.matchedExisting) return MATCHING_PAYMENT_COPY;
  return outcome.receiptNotSaved ? RECEIPT_NOT_SAVED_COPY : null;
}

export type CreatedRecordContext = {
  /** "Booking created" / "Booking recorded" (manual, flexible) / "Order created". */
  createdTitle: "Booking created" | "Booking recorded" | "Order created";
  subject: RecordSubject;
  reference: string;
  /** Pre-formatted, e.g. "$40.00". */
  amountText: string;
};

/**
 * Create Booking / Manual Booking / bulk order: the record exists, its counter
 * payment was not recorded or could not be confirmed. Null for a recorded
 * payment (the screen shows its success copy plus {@link recordedNote}).
 */
export function createdRecordNotice(
  outcome: RecordingOutcome,
  ctx: CreatedRecordContext,
): Notice | null {
  const noun = ctx.subject === "booking" ? "Booking" : "Order";
  const record = `${noun} ${ctx.reference}`;
  const reconcile =
    ctx.subject === "booking"
      ? "The booking may show this amount as paid even though no payment record exists. Ask an administrator to reconcile it."
      : "Record it with the order's Record payment action, or ask an administrator to reconcile it.";
  switch (outcome.kind) {
    case "recorded":
      return null;
    case "rejected":
      return {
        title: `${ctx.createdTitle}, payment not recorded`,
        message: `${record} was saved, but the ${ctx.amountText} payment was not recorded: ${outcome.reason ?? "the server refused it."}\n\nThe money you collected is not affected. ${reconcile}`,
      };
    case "duplicate":
      return {
        title: `${ctx.createdTitle}, payment not added`,
        message: `${record} was saved, but the ${ctx.amountText} payment was not added: ${outcome.reason ?? "its receipt number is already recorded."}\n\nVerify the ${possessive(ctx.subject)} payments before any further action. An administrator can reconcile it.`,
      };
    case "unknown":
      return {
        title: `${ctx.createdTitle}, payment not confirmed`,
        message: `${record} was saved, but the app couldn't confirm whether the ${ctx.amountText} payment was recorded.\n\nVerify the ${possessive(ctx.subject)} payments before any further action, and don't record it again until you have checked.`,
      };
  }
}

/** The acknowledgement asked before another recording on a record with an unconfirmed attempt. */
export function unconfirmedPromptCopy(subject: RecordSubject, amountText: string): Notice {
  return {
    title: "Earlier payment unconfirmed",
    message: `An earlier payment of ${amountText} on this ${subject} could not be confirmed and may already be recorded. Verify its payments before recording another payment.`,
  };
}

/** Another recording for the same record is still waiting for its answer. */
export function blockedNotice(subject: RecordSubject): Notice {
  return {
    title: "Payment in progress",
    message: `A payment for this ${subject} is already being recorded. Wait for it to finish.`,
  };
}
