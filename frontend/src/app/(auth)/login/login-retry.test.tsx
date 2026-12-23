// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { consumeSocialLoginReturnTo, rememberSocialLoginReturnTo } from "@/features/auth/social-login-return-to";
import LoginPage from "./page";

vi.mock("@/config/environment", () => ({ frontendEnvironment: { apiMockingEnabled: true } }));
vi.mock("@/features/auth/application-auth-context-server", () => ({ applicationAuthContextForServer: async () => null }));
vi.mock("@/components/auth/auth-shell", () => ({
  AuthShell: ({ children, footer }: { children: ReactNode; footer: ReactNode }) => <>{children}{footer}</>,
}));
vi.mock("@/components/auth/login-form", () => ({
  LoginForm: ({ returnTo }: { returnTo?: string }) =>
    <button onClick={() => rememberSocialLoginReturnTo(returnTo)}>소셜 로그인</button>,
}));

const target = "/events/7/register";
const failure = { socialLoginError: "true" };
let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

async function open(params: { returnTo?: string; socialLoginError?: string }) {
  const page = await LoginPage({ searchParams: Promise.resolve(params) });
  await act(async () => root.render(page));
  return container.querySelector("a")?.getAttribute("href");
}

it("소셜 로그인 실패 후 이메일 로그인과 소셜 재시도에 같은 신청 주소를 사용한다", async () => {
  rememberSocialLoginReturnTo(target);
  expect(await open(failure)).toBe("/producer-service/login?returnTo=%2Fevents%2F7%2Fregister");
  await act(async () => container.querySelector("button")!.click());
  expect(consumeSocialLoginReturnTo()).toBe(target);
  expect(consumeSocialLoginReturnTo()).toBe("/");
});

it("로그인 주소에 명시한 목적지가 저장한 신청 주소보다 우선한다", async () => {
  rememberSocialLoginReturnTo(target);
  expect(await open({ ...failure, returnTo: "/events/8/register" })).toBe("/producer-service/login?returnTo=%2Fevents%2F8%2Fregister");
  await act(async () => container.querySelector("button")!.click());
  expect(consumeSocialLoginReturnTo()).toBe("/events/8/register");
});

it.each([
  [{}, target],
  [failure, "/admin"],
  [failure, "//example.test/events/7/register"],
  [failure, "/events/7/register?extra=1"],
  [{ ...failure, returnTo: "//example.test" }, target],
] as const)("일반 로그인과 잘못된 주소에는 신청 복귀를 적용하지 않는다 %o %s", async (params, stored) => {
  sessionStorage.setItem("yesulin:social-login:return-to", stored);
  expect(await open(params)).toBe("/producer-service/login");
  await act(async () => container.querySelector("button")!.click());
  expect(consumeSocialLoginReturnTo()).toBe("/");
});
