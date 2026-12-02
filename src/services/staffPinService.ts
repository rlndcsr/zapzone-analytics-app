import { apiRequest } from "../lib/api";
import { activeTerminals, DEFAULT_PIN_LENGTH } from "../lib/staffPins";

/**
 * Employee PINs and shared terminals — the same endpoints the web's
 * StaffPinService calls (StaffPinController / StaffTerminalController). All of
 * them are limited to location managers and administrators server-side.
 */

export type StaffPinRosterEntry = {
  id: number;
  name: string;
  email: string;
  role: string;
  status: string;
  location_id: number | null;
  has_pin: boolean;
  pin_set_at: string | null;
  locked: boolean;
  locked_until: string | null;
};

export type StaffTerminal = {
  id: number;
  label: string;
  device_id: string;
  location_id: number;
  ceiling_role: string;
  idle_seconds: number | null;
  idle_disabled: boolean;
  elevated_idle_seconds: number | null;
  last_seen_at: string | null;
  revoked_at?: string | null;
  location?: { id: number; name: string } | null;
};

export type StaffTerminalChanges = Partial<{
  label: string;
  idle_seconds: number | null;
  idle_disabled: boolean;
  elevated_idle_seconds: number | null;
}>;

type ListResponse<T> = { success?: boolean; data?: T[] | null };

export async function fetchStaffPinRoster(
  token: string,
): Promise<StaffPinRosterEntry[]> {
  const res = await apiRequest<ListResponse<StaffPinRosterEntry>>(
    "/api/staff-pin/roster",
    { token },
  );
  return res?.data ?? [];
}

/** The PIN length the server enforces (config staff_pins.length, 6 by default). */
export async function fetchStaffPinLength(token: string): Promise<number> {
  const res = await apiRequest<{ data?: { pin_length?: number } | null }>(
    "/api/staff-pin/status",
    { token },
  );
  const length = Number(res?.data?.pin_length);
  return Number.isInteger(length) && length > 0 ? length : DEFAULT_PIN_LENGTH;
}

export async function issueStaffPin(
  token: string,
  userId: number,
  pin: string,
): Promise<void> {
  await apiRequest(`/api/staff-pin/users/${userId}`, {
    method: "POST",
    token,
    body: { pin },
  });
}

export async function clearStaffPin(token: string, userId: number): Promise<void> {
  await apiRequest(`/api/staff-pin/users/${userId}`, {
    method: "DELETE",
    token,
  });
}

export async function unlockStaffPin(token: string, userId: number): Promise<void> {
  await apiRequest(`/api/staff-pin/users/${userId}/unlock`, {
    method: "POST",
    token,
  });
}

/** Shared terminals still in use — revoked ones are dropped (see activeTerminals). */
export async function fetchStaffTerminals(token: string): Promise<StaffTerminal[]> {
  const res = await apiRequest<ListResponse<StaffTerminal>>(
    "/api/staff-terminals",
    { token },
  );
  return activeTerminals(res?.data ?? []);
}

export async function updateStaffTerminal(
  token: string,
  id: number,
  changes: StaffTerminalChanges,
): Promise<void> {
  await apiRequest(`/api/staff-terminals/${id}`, {
    method: "PATCH",
    token,
    body: changes,
  });
}

export async function revokeStaffTerminal(token: string, id: number): Promise<void> {
  await apiRequest(`/api/staff-terminals/${id}`, {
    method: "DELETE",
    token,
  });
}

/* ---------------------------------------------- this device as a terminal -- */

const TERMINAL_HEADER = "X-Staff-Terminal";

/**
 * POST /staff-terminals — sets this device up as a shared terminal. The server
 * refuses a PIN session: it needs a full email-and-password sign-in.
 */
export async function enrollStaffTerminal(
  token: string,
  params: { deviceId: string; label: string; locationId: number },
): Promise<{ terminal: StaffTerminal; token: string }> {
  const res = await apiRequest<{
    data?: { terminal: StaffTerminal; token: string } | null;
  }>("/api/staff-terminals", {
    method: "POST",
    token,
    body: {
      device_id: params.deviceId,
      label: params.label,
      location_id: params.locationId,
      idle_seconds: null,
      idle_disabled: false,
    },
  });
  if (!res?.data?.token || !res.data.terminal) {
    throw new Error("The device could not be set up. Please try again.");
  }
  return res.data;
}

export type TerminalContext = {
  registered: boolean;
  label?: string;
  location_id?: number;
  location_name?: string | null;
  ceiling_role?: string;
  idle_seconds?: number | null;
  idle_disabled?: boolean;
  elevated_idle_seconds?: number;
  pin_length?: number;
};

/**
 * GET /staff-pin/terminal-context — whether the server still knows this
 * terminal, and how long it may sit idle. The bearer is optional; with one,
 * the answer uses the signed-in person's (manager/admin) idle time.
 */
export async function fetchTerminalContext(
  terminalToken: string,
  bearer?: string | null,
): Promise<TerminalContext> {
  const res = await apiRequest<{ data?: TerminalContext | null }>(
    "/api/staff-pin/terminal-context",
    {
      token: bearer ?? undefined,
      publicEndpoint: true,
      headers: { [TERMINAL_HEADER]: terminalToken },
    },
  );
  if (typeof res?.data?.registered !== "boolean") {
    throw new Error("The terminal check did not get a usable answer.");
  }
  return res.data;
}

export type PinSession = {
  user: Record<string, unknown>;
  role: string;
  token: string;
  data: {
    effective_role: string;
    account_role: string;
    elevated: boolean;
    expires_at: string;
    idle_seconds: number | null;
    idle_disabled: boolean;
    terminal_label: string;
    location_id: number;
  };
};

/** POST /staff-pin/unlock — a PIN at this terminal becomes a session for its owner. */
export async function unlockWithStaffPin(
  terminalToken: string,
  pin: string,
): Promise<PinSession> {
  return apiRequest<PinSession>("/api/staff-pin/unlock", {
    method: "POST",
    publicEndpoint: true,
    headers: { [TERMINAL_HEADER]: terminalToken },
    body: { pin },
  });
}

/** POST /staff-pin/lock — ends the signed-in person's token as the PIN screen goes up. */
export async function lockStaffTerminal(
  token: string,
  terminalToken: string,
  reason = "idle",
): Promise<void> {
  await apiRequest("/api/staff-pin/lock", {
    method: "POST",
    token,
    publicEndpoint: true,
    headers: { [TERMINAL_HEADER]: terminalToken },
    body: { reason },
  });
}
