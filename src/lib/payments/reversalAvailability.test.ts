// Refunds and voids are switched off: nothing offers them and nothing sends them.
//
// The second half drives the REAL `paymentsService.ts` with a recording stand-in for `apiRequest`
// (module hooks, as in `sessionLifecycle.test.ts`), once as shipped and once with the switches on.
// No request leaves the process.

import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { before, beforeEach, describe, it } from "node:test";

import {
  canManualRefund,
  canRefund,
  canVoid,
  isBulkActionOffered,
  REFUNDS_ENABLED,
  reversalRefusal,
  type ReversiblePayment,
  VOIDS_ENABLED,
} from "./reversalAvailability.ts";

const ON = { refunds: true, voids: true };
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

const payment = (over: Partial<ReversiblePayment> = {}): ReversiblePayment => ({
  payableId: 7,
  payableType: "booking",
  status: "completed",
  method: "authorize.net",
  paidAt: hoursAgo(1),
  createdAt: hoursAgo(1),
  ...over,
});

const STATUSES = ["completed", "pending", "refunded", "voided", "failed"];
const METHODS = ["authorize.net", "card", "cash", "in-store", "paylater"];

describe("switched off (as shipped)", () => {
  it("both switches are off", () => {
    assert.equal(REFUNDS_ENABLED, false);
    assert.equal(VOIDS_ENABLED, false);
  });

  it("offers no refund, manual refund or void for any status and method", () => {
    for (const status of STATUSES) {
      for (const method of METHODS) {
        const p = payment({ status, method });
        assert.equal(canRefund(p), false, `refund ${status}/${method}`);
        assert.equal(canManualRefund(p), false, `manual refund ${status}/${method}`);
        assert.equal(canVoid(p), false, `void ${status}/${method}`);
      }
    }
  });

  it("drops only Refund from the purchase bulk actions", () => {
    const offered = ["confirmed", "checked-in", "cancelled", "refunded", "delete"].filter((a) =>
      isBulkActionOffered(a),
    );
    assert.deepEqual(offered, ["confirmed", "checked-in", "cancelled", "delete"]);
  });

  it("refuses to send either kind", () => {
    assert.match(reversalRefusal("refund") ?? "", /Nothing was sent/);
    assert.match(reversalRefusal("void") ?? "", /Nothing was sent/);
  });
});

describe("switched on — the previous rules return", () => {
  it("refunds completed Authorize.Net payments only", () => {
    assert.equal(canRefund(payment(), ON), true);
    assert.equal(canRefund(payment({ status: "pending" }), ON), false);
    assert.equal(canRefund(payment({ status: "refunded" }), ON), false);
    assert.equal(canRefund(payment({ method: "cash" }), ON), false);
  });

  it("records manual refunds for completed cash, card and in-store payments only", () => {
    for (const method of ["cash", "card", "in-store"]) {
      assert.equal(canManualRefund(payment({ method }), ON), true, method);
    }
    assert.equal(canManualRefund(payment(), ON), false);
    assert.equal(canManualRefund(payment({ method: "cash", status: "pending" }), ON), false);
  });

  it("voids recent completed or pending Authorize.Net payments only", () => {
    assert.equal(canVoid(payment(), ON), true);
    assert.equal(canVoid(payment({ status: "pending" }), ON), true);
    assert.equal(canVoid(payment({ paidAt: hoursAgo(49) }), ON), false);
    assert.equal(canVoid(payment({ paidAt: null, createdAt: hoursAgo(49) }), ON), false);
    assert.equal(canVoid(payment({ method: "card" }), ON), false);
    assert.equal(canVoid(payment({ status: "voided" }), ON), false);
  });

  it("needs a linked record", () => {
    for (const over of [{ payableId: null }, { payableType: null }]) {
      assert.equal(canRefund(payment(over), ON), false);
      assert.equal(canVoid(payment(over), ON), false);
      assert.equal(canManualRefund(payment({ ...over, method: "cash" }), ON), false);
    }
  });

  it("keeps the two switches independent", () => {
    const refundsOnly = { refunds: true, voids: false };
    assert.equal(canRefund(payment(), refundsOnly), true);
    assert.equal(canVoid(payment(), refundsOnly), false);
    assert.equal(reversalRefusal("refund", refundsOnly), null);
    assert.notEqual(reversalRefusal("void", refundsOnly), null);
    assert.equal(isBulkActionOffered("refunded", refundsOnly), true);
  });
});

/* ------------------------------------------------- the real request functions */

type Call = { path: string; method?: string };
const calls: Call[] = [];
(globalThis as { __reversalCalls?: Call[] }).__reversalCalls = calls;

const STUBS: Record<string, string> = {
  "../lib/api": `
    export class ApiError extends Error {}
    export const apiUrl = (p) => p;
    export async function apiRequest(path, options = {}) {
      globalThis.__reversalCalls.push({ path, method: options.method });
      return {};
    }
  `,
  "../lib/session": `export const getToken = () => "test-token";`,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.prototype.hasOwnProperty.call(STUBS, specifier)) {
      return { url: `stub:${specifier}`, shortCircuit: true };
    }
    if (specifier.startsWith(".") && !/\.(?:[cm]?[jt]sx?|json)(?:\?.*)?$/.test(specifier)) {
      const resolved = nextResolve(`${specifier}.ts`, context);
      // The "?on" copy of the service gets a "?on" copy of the switches.
      return specifier.endsWith("/reversalAvailability") && context.parentURL?.endsWith("?on")
        ? { ...resolved, url: `${resolved.url}?on` }
        : resolved;
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith("stub:")) {
      return { format: "module", source: STUBS[url.slice("stub:".length)], shortCircuit: true };
    }
    const loaded = nextLoad(url, context);
    if (!url.endsWith("reversalAvailability.ts?on")) return loaded;
    const source = String(loaded.source).replace(/(_ENABLED: boolean = )false/g, "$1true");
    return { ...loaded, source };
  },
});

type Service = typeof import("../../services/paymentsService.ts");

describe("the request functions", () => {
  let shipped: Service;
  let switchedOn: Service;

  before(async () => {
    shipped = await import("../../services/paymentsService.ts");
    const onUrl = "../../services/paymentsService.ts?on";
    switchedOn = (await import(onUrl)) as Service;
  });
  beforeEach(() => {
    calls.length = 0;
  });

  it("switched off: a refund resolves as a plain failure and sends nothing", async () => {
    const outcome = await shipped.refundPayment("test-token", 5);
    assert.equal(outcome.kind, "failed");
    assert.match(outcome.kind === "failed" ? outcome.message : "", /Nothing was sent/);
    assert.deepEqual(calls, []);
  });

  it("switched off: manual refund and void reject and send nothing", async () => {
    await assert.rejects(shipped.manualRefundPayment("test-token", 5), /Nothing was sent/);
    await assert.rejects(shipped.voidPayment("test-token", 5), /Nothing was sent/);
    assert.deepEqual(calls, []);
  });

  it("switched off: deleting and restoring a payment still work", async () => {
    await shipped.deletePayment("test-token", 5);
    await shipped.restorePayment("test-token", 5);
    assert.deepEqual(calls, [
      { path: "/api/payments/5", method: "DELETE" },
      { path: "/api/payments/5/restore", method: "PATCH" },
    ]);
  });

  it("switched on: each function sends its one original request", async () => {
    await switchedOn.refundPayment("test-token", 5);
    await switchedOn.manualRefundPayment("test-token", 5);
    await switchedOn.voidPayment("test-token", 5);
    assert.deepEqual(calls, [
      { path: "/api/payments/5/refund", method: "PATCH" },
      { path: "/api/payments/5/manual-refund", method: "PATCH" },
      { path: "/api/payments/5/void", method: "PATCH" },
    ]);
  });
});
