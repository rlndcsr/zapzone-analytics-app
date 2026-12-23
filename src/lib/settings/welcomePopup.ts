/**
 * Booking-site welcome pop-up setting (company-wide, `companies.welcome_popup_enabled`).
 *
 * Mirrors the Web Admin Settings > Booking Site row and its service
 * (bng-fe@a804358: `pages/admin/Settings.tsx`, `services/SettingsService.ts`) against
 * Backend bng-be@7ecd4a3 (`CompanyController::show/update`). Pure: no native imports,
 * so `node --test` can load it.
 */

/** What the row shows: still loading, a known value, or the read failed. */
export type WelcomePopupState = "loading" | "on" | "off" | "error";

/**
 * Only a company admin sees the row, as on Web. The Backend also accepts the
 * `admin` role for the update (KL-ADMIN-011); Web and Mobile both show it to
 * company_admin only. This is a UX gate, not a security boundary: the Backend's
 * role check on `PUT /api/companies/{id}` is the authority.
 */
export function canManageWelcomePopup(role: string | null | undefined): boolean {
  return role === "company_admin";
}

/**
 * Reads the setting from a `GET /api/companies/{id}` body's `data`. Same as Web:
 * on only when the server says exactly `true`. A missing key (older or
 * unmigrated server) reads as off, which is what the booking site does then too:
 * `storefront` reports `false` when the column doesn't exist.
 */
export function welcomePopupFromCompany(data: unknown): boolean {
  if (!data || typeof data !== "object") return false;
  return (data as { welcome_popup_enabled?: unknown }).welcome_popup_enabled === true;
}

/**
 * Whether a `PUT /api/companies/{id}` reply confirms the value that was sent.
 * Same as Web: the reply's `data.welcome_popup_enabled` must equal it exactly.
 * An older server drops the unknown key, so its reply has no value and the
 * save is reported as not done.
 */
export function welcomePopupSaveConfirmed(sent: boolean, data: unknown): boolean {
  if (!data || typeof data !== "object") return false;
  return (data as { welcome_popup_enabled?: unknown }).welcome_popup_enabled === sent;
}

/** The value a tap asks for, or null while the current value isn't known. */
export function welcomePopupNextValue(state: WelcomePopupState): boolean | null {
  if (state === "off") return true;
  if (state === "on") return false;
  return null;
}

/** Web's copy, word for word (the read-error line differs: see below). */
export const WELCOME_POPUP_COPY = {
  label: "Welcome pop-up",
  on: "On — first-time visitors to a location page are asked for their name and phone number",
  off: "Off — visitors go straight to the location page",
  loading: "Checking…",
  turnedOn: "Welcome pop-up turned on",
  turnedOff: "Welcome pop-up turned off",
  notSaved: "The welcome pop-up setting could not be saved yet. Please try again later.",
  saveFailed: "Could not save the welcome pop-up setting. Please try again.",
} as const;

/**
 * The message for a failed save. As on Web, the server's own `message` when it
 * sent one (e.g. the 403 "Only a company admin can turn the welcome pop-up on
 * or off."), otherwise Web's fallback. A transport failure (status 0: no reply)
 * keeps the API client's "Network error…" / "timed out" message, which says
 * more than the fallback.
 */
export function welcomePopupSaveError(err: unknown): string {
  if (err && typeof err === "object") {
    const e = err as { status?: unknown; body?: unknown; message?: unknown };
    // No reply: `body` holds the original exception, not a server body.
    if (e.status === 0) {
      return typeof e.message === "string" && e.message.trim()
        ? e.message
        : WELCOME_POPUP_COPY.saveFailed;
    }
    const body = e.body;
    if (body && typeof body === "object") {
      const message = (body as { message?: unknown }).message;
      if (typeof message === "string" && message.trim()) return message;
    }
  }
  return WELCOME_POPUP_COPY.saveFailed;
}

/**
 * The line under the label. The read-error line is Mobile's own: Web says
 * "reload the page", and here the row itself retries when tapped.
 */
export const WELCOME_POPUP_READ_ERROR = "Couldn't check right now — tap to try again";

export function welcomePopupDescription(state: WelcomePopupState): string {
  if (state === "on") return WELCOME_POPUP_COPY.on;
  if (state === "off") return WELCOME_POPUP_COPY.off;
  if (state === "loading") return WELCOME_POPUP_COPY.loading;
  return WELCOME_POPUP_READ_ERROR;
}
