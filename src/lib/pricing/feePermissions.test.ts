import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { FEE_ADMIN_ONLY_MESSAGE, canManageFees } from "./feePermissions.ts";

describe("canManageFees — company admins only (FR-014, Q3-A)", () => {
  it("allows company_admin", () => {
    assert.equal(canManageFees("company_admin"), true);
  });

  it("refuses every other role, a missing role and lookalikes", () => {
    for (const role of [
      "location_manager",
      "attendant",
      "admin",
      "",
      null,
      undefined,
      "COMPANY_ADMIN",
      "company_admin ",
      "super_admin",
    ]) {
      assert.equal(canManageFees(role), false, JSON.stringify(role));
    }
  });

  it("shows the Backend's 403 wording as the read-only note", () => {
    assert.equal(FEE_ADMIN_ONLY_MESSAGE, "Only company admins can add or change fees.");
  });
});
