/**
 * Whether refunds and voids can be used right now, and which payments qualify.
 *
 * The Backend turned these routes off (bng-be 3199571: `payments/{id}/refund`,
 * `/manual-refund`, `/void`), and the web hides the actions with the same two
 * switches (bng-fe `PaymentService.ts`, REFUNDS_ENABLED / VOIDS_ENABLED).
 *
 * To bring them back, set the switches to true once the Backend routes are
 * live. Fix manual refund first: the Backend requires `notes`, which
 * `manualRefundPayment` doesn't send (KL-PAYMENT-009).
 *
 * This only stops the app from asking. The Backend decides what is allowed.
 */
import type { PaymentRow } from "../../services/paymentsService";

export type ReversalSwitches = { refunds: boolean; voids: boolean };

export const REFUNDS_ENABLED: boolean = false;
export const VOIDS_ENABLED: boolean = false;

const CURRENT: ReversalSwitches = { refunds: REFUNDS_ENABLED, voids: VOIDS_ENABLED };

export type ReversiblePayment = Pick<
  PaymentRow,
  "payableId" | "payableType" | "status" | "method" | "paidAt" | "createdAt"
>;

/** A payment can only be acted on when it is linked to something payable. */
const hasPayable = (p: ReversiblePayment) => p.payableId != null && !!p.payableType;

/** Gateway refund — settled Authorize.Net charges only (web `canRefund`). */
export function canRefund(p: ReversiblePayment, on: ReversalSwitches = CURRENT): boolean {
  return on.refunds && hasPayable(p) && p.status === "completed" && p.method === "authorize.net";
}

/**
 * Void — Authorize.Net only, before settlement. The web treats anything older
 * than two days as settled and hides the action (web `canVoid`).
 */
export function canVoid(p: ReversiblePayment, on: ReversalSwitches = CURRENT): boolean {
  if (!on.voids || !hasPayable(p)) return false;
  if (p.status !== "completed" && p.status !== "pending") return false;
  if (p.method !== "authorize.net") return false;
  const when = p.paidAt ?? p.createdAt;
  if (when) {
    const twoDaysMs = 2 * 24 * 60 * 60 * 1000;
    if (Date.now() - new Date(when).getTime() > twoDaysMs) return false;
  }
  return true;
}

/** Manual refund — cash / in-store / card, recorded without a gateway call. */
export function canManualRefund(p: ReversiblePayment, on: ReversalSwitches = CURRENT): boolean {
  return (
    on.refunds &&
    hasPayable(p) &&
    p.status === "completed" &&
    ["in-store", "cash", "card"].includes(p.method)
  );
}

/**
 * Whether a purchase bulk action is offered. Only the bulk "Refund" status
 * follows the refund switch, as on the web; the single-purchase "Refunded"
 * status stays.
 */
export function isBulkActionOffered(action: string, on: ReversalSwitches = CURRENT): boolean {
  return action !== "refunded" || on.refunds;
}

/**
 * Why a refund or void request must not be sent, or null when it may be. The
 * request functions check this themselves, so an open dialog or a future caller
 * can't get past the hidden buttons.
 */
export function reversalRefusal(
  kind: "refund" | "void",
  on: ReversalSwitches = CURRENT,
): string | null {
  if (kind === "refund") {
    return on.refunds ? null : "Refunds aren't available in the app right now. Nothing was sent.";
  }
  return on.voids ? null : "Voids aren't available in the app right now. Nothing was sent.";
}
