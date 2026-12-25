import { eventRegistrationReturnTo, safeAuthReturnTo } from "./return-to";

const SOCIAL_LOGIN_RETURN_TO_KEY = "yesulin:social-login:return-to";
export const DEFAULT_APPLICANT_LOGIN_RETURN_TO = "/";

export function rememberSocialLoginReturnTo(returnTo?: string) {
  if (typeof window === "undefined") return;

  try {
    const safeReturnTo = safeAuthReturnTo(returnTo);
    if (safeReturnTo) {
      window.sessionStorage.setItem(SOCIAL_LOGIN_RETURN_TO_KEY, safeReturnTo);
    } else {
      window.sessionStorage.removeItem(SOCIAL_LOGIN_RETURN_TO_KEY);
    }
  } catch {
    // 저장소를 사용할 수 없어도 소셜 로그인 자체는 계속 진행한다.
  }
}

export function storedEventRegistrationReturnTo() {
  if (typeof window === "undefined") return undefined;
  try {
    const stored = window.sessionStorage.getItem(SOCIAL_LOGIN_RETURN_TO_KEY);
    return eventRegistrationReturnTo(stored ?? undefined);
  } catch {
    return undefined;
  }
}

export function consumeSocialLoginReturnTo() {
  if (typeof window === "undefined") return DEFAULT_APPLICANT_LOGIN_RETURN_TO;

  try {
    const storedReturnTo = window.sessionStorage.getItem(SOCIAL_LOGIN_RETURN_TO_KEY) ?? undefined;
    window.sessionStorage.removeItem(SOCIAL_LOGIN_RETURN_TO_KEY);
    return safeAuthReturnTo(storedReturnTo) ?? DEFAULT_APPLICANT_LOGIN_RETURN_TO;
  } catch {
    return DEFAULT_APPLICANT_LOGIN_RETURN_TO;
  }
}
