// Who may add, change, switch on/off or delete a fee support (spec 007, Q3-A).
// Web Admin 1857a4d shows those controls to `company_admin` only; Backend 2cb5913 also accepts
// `admin` (documented discrepancy, KL-PRICE-014). This is a user-experience gate: the Backend's
// `denyFeeChanges` 403 is the real boundary. Read the role from the current session — on a shared
// terminal that is the PIN's effective role.

export const FEE_ADMIN_ONLY_MESSAGE = "Only company admins can add or change fees.";

export function canManageFees(role: string | null | undefined): boolean {
  return role === "company_admin";
}
