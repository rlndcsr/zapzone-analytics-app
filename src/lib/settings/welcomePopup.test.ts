import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  WELCOME_POPUP_COPY,
  WELCOME_POPUP_READ_ERROR,
  canManageWelcomePopup,
  welcomePopupDescription,
  welcomePopupFromCompany,
  welcomePopupNextValue,
  welcomePopupSaveConfirmed,
  welcomePopupSaveError,
} from "./welcomePopup.ts";

describe("canManageWelcomePopup", () => {
  it("shows the row to company admins only, as on Web", () => {
    assert.equal(canManageWelcomePopup("company_admin"), true);
    assert.equal(canManageWelcomePopup("location_manager"), false);
    assert.equal(canManageWelcomePopup("attendant"), false);
    assert.equal(canManageWelcomePopup("admin"), false);
    assert.equal(canManageWelcomePopup(null), false);
    assert.equal(canManageWelcomePopup(undefined), false);
  });
});

describe("welcomePopupFromCompany", () => {
  it("is on only for exactly true", () => {
    assert.equal(welcomePopupFromCompany({ welcome_popup_enabled: true }), true);
    assert.equal(welcomePopupFromCompany({ welcome_popup_enabled: false }), false);
  });

  it("reads a missing or malformed value as off (Web parity: `=== true`)", () => {
    assert.equal(welcomePopupFromCompany({}), false);
    assert.equal(welcomePopupFromCompany({ welcome_popup_enabled: 1 }), false);
    assert.equal(welcomePopupFromCompany({ welcome_popup_enabled: "true" }), false);
    assert.equal(welcomePopupFromCompany({ welcome_popup_enabled: null }), false);
    assert.equal(welcomePopupFromCompany(null), false);
    assert.equal(welcomePopupFromCompany(undefined), false);
    assert.equal(welcomePopupFromCompany("x"), false);
  });
});

describe("welcomePopupSaveConfirmed", () => {
  it("confirms only a reply that states the sent value", () => {
    assert.equal(welcomePopupSaveConfirmed(true, { welcome_popup_enabled: true }), true);
    assert.equal(welcomePopupSaveConfirmed(false, { welcome_popup_enabled: false }), true);
  });

  it("rejects a contradicting reply in both directions", () => {
    assert.equal(welcomePopupSaveConfirmed(true, { welcome_popup_enabled: false }), false);
    assert.equal(welcomePopupSaveConfirmed(false, { welcome_popup_enabled: true }), false);
  });

  it("rejects a reply without a boolean (older server drops the field)", () => {
    assert.equal(welcomePopupSaveConfirmed(true, {}), false);
    assert.equal(welcomePopupSaveConfirmed(false, {}), false);
    assert.equal(welcomePopupSaveConfirmed(false, { welcome_popup_enabled: 0 }), false);
    assert.equal(welcomePopupSaveConfirmed(true, { welcome_popup_enabled: 1 }), false);
    assert.equal(welcomePopupSaveConfirmed(false, null), false);
    assert.equal(welcomePopupSaveConfirmed(false, undefined), false);
  });
});

describe("welcomePopupNextValue", () => {
  it("flips a known value", () => {
    assert.equal(welcomePopupNextValue("off"), true);
    assert.equal(welcomePopupNextValue("on"), false);
  });

  it("sends nothing while the value is unknown", () => {
    assert.equal(welcomePopupNextValue("loading"), null);
    assert.equal(welcomePopupNextValue("error"), null);
  });
});

describe("welcomePopupDescription", () => {
  it("uses Web's copy for each known state", () => {
    assert.equal(
      welcomePopupDescription("on"),
      "On — first-time visitors to a location page are asked for their name and phone number",
    );
    assert.equal(
      welcomePopupDescription("off"),
      "Off — visitors go straight to the location page",
    );
    assert.equal(welcomePopupDescription("loading"), "Checking…");
    assert.equal(welcomePopupDescription("error"), WELCOME_POPUP_READ_ERROR);
  });
});

describe("welcomePopupSaveError", () => {
  it("prefers the server's message, e.g. the role 403", () => {
    const err = Object.assign(new Error("Only a company admin can turn the welcome pop-up on or off."), {
      status: 403,
      body: { success: false, message: "Only a company admin can turn the welcome pop-up on or off." },
    });
    assert.equal(
      welcomePopupSaveError(err),
      "Only a company admin can turn the welcome pop-up on or off.",
    );
  });

  it("keeps the transport message when there was no reply", () => {
    const err = Object.assign(new Error("Network error. Please check your connection and try again."), {
      status: 0,
      body: new TypeError("Network request failed"),
    });
    assert.equal(
      welcomePopupSaveError(err),
      "Network error. Please check your connection and try again.",
    );
  });

  it("falls back to Web's message otherwise", () => {
    const noMessage = Object.assign(new Error("Something went wrong. Please try again."), {
      status: 500,
      body: null,
    });
    assert.equal(welcomePopupSaveError(noMessage), WELCOME_POPUP_COPY.saveFailed);
    assert.equal(
      welcomePopupSaveError(Object.assign(new Error("x"), { status: 422, body: { message: "  " } })),
      WELCOME_POPUP_COPY.saveFailed,
    );
    assert.equal(welcomePopupSaveError(undefined), WELCOME_POPUP_COPY.saveFailed);
    assert.equal(welcomePopupSaveError("boom"), WELCOME_POPUP_COPY.saveFailed);
  });
});
