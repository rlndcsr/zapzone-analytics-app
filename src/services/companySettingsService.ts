import { apiRequest } from "../lib/api";
import {
  welcomePopupFromCompany,
  welcomePopupSaveConfirmed,
} from "../lib/settings/welcomePopup";

type CompanyResponse = {
  success?: boolean;
  message?: string;
  data?: unknown;
};

/**
 * The company's booking-site welcome pop-up setting.
 * `GET /api/companies/{id}` (`staff` middleware; the controller's company guard
 * scopes it to the caller's own company). Same request as Web's
 * `getWelcomePopupEnabled`.
 */
export async function getWelcomePopupEnabled(
  companyId: number,
  token: string,
  signal?: AbortSignal,
): Promise<boolean> {
  const res = await apiRequest<CompanyResponse>(`/api/companies/${companyId}`, {
    token,
    signal,
  });
  return welcomePopupFromCompany(res?.data);
}

/**
 * Turns the welcome pop-up on or off. `PUT /api/companies/{id}` with only
 * `welcome_popup_enabled`, as Web sends it. The route allows company_admin,
 * admin and location_manager, and the controller then refuses anyone but
 * company_admin and admin with a 403.
 *
 * Resolves `true` only when the reply states the value that was sent; `false`
 * means the server answered but didn't confirm it (for example an older server
 * that drops the field). Throws `ApiError` on a failed request.
 */
export async function saveWelcomePopupEnabled(
  companyId: number,
  enabled: boolean,
  token: string,
): Promise<boolean> {
  const res = await apiRequest<CompanyResponse>(`/api/companies/${companyId}`, {
    method: "PUT",
    token,
    body: { welcome_popup_enabled: enabled },
  });
  return welcomePopupSaveConfirmed(enabled, res?.data);
}
