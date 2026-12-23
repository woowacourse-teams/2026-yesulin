import { eventRegistrationReturnTo } from "./return-to";

export const PRODUCER_DASHBOARD_PATH = "/producers";
export const PRODUCER_LOGIN_PATH = "/producer-service/login";

export function openProducerWorkspace(returnTo?: string) {
  window.location.assign(eventRegistrationReturnTo(returnTo) ?? PRODUCER_DASHBOARD_PATH);
}
