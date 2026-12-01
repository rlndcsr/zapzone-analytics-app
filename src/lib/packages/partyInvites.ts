// A package's party invitations setting, `party_invites_enabled` (BANG 11-26 WS6; Web Admin
// 47b70b1, Backend 2bbd0fa). When on, the booking confirmation email links the customer to the
// Party Organizer. The Backend column defaults to false, accepts `sometimes|boolean`, keeps the
// stored value when an update omits it, and returns it as a boolean (PackageResource).
//
// Only a real boolean is a known value: a missing, null, numeric or string field is UNKNOWN and is
// never read as false. A reply that echoes the value confirms what the server returned — not, on
// its own, what the database stored (an unmigrated database casts a missing column to false).

export const PARTY_INVITES_LABEL = "Send party invitations and waivers";

export const PARTY_INVITES_HELP =
  "When on, the booking confirmation email includes a link where the customer signs in to invite their party guests, send waiver links and see who has signed.";

export const PARTY_INVITES_UNKNOWN_HELP =
  "The current setting couldn't be determined, so it can't be changed here.";

/** The setting as the server stated it: a boolean, or null when it said nothing usable. */
export function partyInvitesFrom(raw: unknown): boolean | null {
  return typeof raw === "boolean" ? raw : null;
}

/** Create always sends the toggle's explicit value (Web parity; the toggle starts off). */
export function partyInvitesCreateField(value: boolean): { party_invites_enabled: boolean } {
  return { party_invites_enabled: value };
}

/**
 * The value an edit sends, or undefined to omit it (approved D1). Sent only when the loaded value
 * is known and staff changed it — changing it and changing it back sends nothing, and an unknown
 * value is never overwritten with a guess. Omitting it keeps the Backend's stored value.
 */
export function partyInvitesEditValue(loaded: boolean | null, current: boolean): boolean | undefined {
  return loaded !== null && current !== loaded ? current : undefined;
}

/** A duplicate copies the source's known value and omits an unknown one (approved D2). */
export function partyInvitesDuplicateField(source: boolean | null): { party_invites_enabled?: boolean } {
  return source === null ? {} : { party_invites_enabled: source };
}

export type PartyInvitesCheck =
  /** The reply states the value that was sent. */
  | "confirmed"
  /** The reply states the other value. */
  | "contradicted"
  /** The reply doesn't state a boolean (an older server, or a malformed reply). */
  | "unconfirmed";

/** F1 — what the reply says about a value that was sent, in either direction. */
export function confirmPartyInvites(sent: boolean, returned: unknown): PartyInvitesCheck {
  const stated = partyInvitesFrom(returned);
  if (stated === null) return "unconfirmed";
  return stated === sent ? "confirmed" : "contradicted";
}

/**
 * The reply check for a request that may have omitted the field: null when nothing was sent
 * (an unchanged edit, or a duplicate of an unknown source), so there is nothing to confirm.
 */
export function partyInvitesReplyCheck(sent: boolean | undefined, returned: unknown): PartyInvitesCheck | null {
  return sent === undefined ? null : confirmPartyInvites(sent, returned);
}

/**
 * The edit form's new baseline after a save that sent `sent`: the value the reply stated (the
 * sent value when confirmed, the other one when contradicted), or null (unknown, so the switch is
 * disabled) when the reply didn't say. Only matters while the form stays open after a save.
 */
export function partyInvitesAfterSave(sent: boolean, check: PartyInvitesCheck): boolean | null {
  if (check === "confirmed") return sent;
  if (check === "contradicted") return !sent;
  return null;
}

export const PARTY_INVITES_NOT_CONFIRMED =
  "The package was saved, but the party invitation setting could not be confirmed. Please check the package settings.";

export const PARTY_INVITES_NOT_COPIED =
  "The original package's party invitation setting couldn't be verified, so it wasn't copied. Please check the copy's settings.";

/**
 * The line to add to a successful save or duplicate, or null when nothing needs saying. The
 * package operation itself succeeded either way; this never asks staff to repeat it.
 *  • `null` check (nothing was sent) → nothing, except for a duplicate whose source was unknown.
 */
export function partyInvitesNote(
  check: PartyInvitesCheck | null,
  options: { sourceUnknown?: boolean } = {},
): string | null {
  if (options.sourceUnknown) return PARTY_INVITES_NOT_COPIED;
  if (check === null || check === "confirmed") return null;
  return PARTY_INVITES_NOT_CONFIRMED;
}
