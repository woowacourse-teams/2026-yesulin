import { describe, expect, it } from "vitest";
import { authSuccessReturnTo, buildTypedApplicationAuthReturnTo, eventAuthLink, eventRegistrationReturnTo } from "./return-to";

it("이벤트 신청 주소만 공연사 로그인과 가입에 전달하고 소셜 로그인 목적지도 그대로 둔다", () => {
  const target = "/events/7/register";
  expect(eventRegistrationReturnTo(target)).toBe(target);
  expect(authSuccessReturnTo(target)).toBe(target);
  expect(eventAuthLink("/login", target)).toBe("/login?returnTo=%2Fevents%2F7%2Fregister");
  for (const path of ["//example.test", "/events/0/register", "/events/7/register?a=1", "/admin", "/events/7/register#other"]) {
    expect(eventRegistrationReturnTo(path)).toBeUndefined();
    expect(eventAuthLink("/signup", path)).toBe("/signup");
  }
});

describe("buildTypedApplicationAuthReturnTo", () => {
  it("OTR 지원서의 현재 단계를 반환 주소에 보존한다", () => {
    expect(buildTypedApplicationAuthReturnTo("OTR", "audition/id", [], "media"))
      .toBe("/apply/standard/audition%2Fid?step=media");
  });
});
