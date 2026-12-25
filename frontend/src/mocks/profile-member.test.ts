import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { setupServer } from "msw/node";
import type { UpdateProfileRequest } from "@/features/applicants/types";
import { mockCurrentSession } from "./auth-handlers";
import { handlers } from "./handlers";

vi.mock("@/config/environment", () => ({ frontendEnvironment: { producerApiEnabled: false } }));
vi.mock("./auth-handlers", async (original) => ({
  ...await original<typeof import("./auth-handlers")>(), mockCurrentSession: vi.fn(),
}));

const server = setupServer(...handlers);
const origin = "https://example.test";
const session = vi.mocked(mockCurrentSession);

beforeAll(() => {
  vi.stubGlobal("location", new URL(origin));
  server.listen({ onUnhandledRequest: "error" });
});

afterAll(() => {
  server.close();
  vi.unstubAllGlobals();
});

describe.each([
  { path: "/api/v1/applicants/me/profile-imports", role: "APPLICANT", field: "current", status: "ACTIVE" },
  { path: "/api/me/profile", role: "APPLICANT", field: "answers", status: "ACTIVE" },
  { path: "/api/v1/producers/me", role: "PRODUCER", field: "companyName", status: "PENDING" },
] as const)("$path 회원 정보 조회", ({ path, role, field, status }) => {
  const member = { role, memberId: 12, status };
  const get = (value: string) => fetch(origin + path, { headers: { "X-Expected-Member-Id": value } });

  it("기존 조회는 그대로 두고 작성자가 일치할 때만 확인한 회원 번호를 보낸다", async () => {
    session.mockReturnValue(member);
    const legacy = await fetch(origin + path);
    expect(legacy.status).toBe(200);
    expect(legacy.headers.has("X-Verified-Member-Id")).toBe(false);
    const verified = await get("12");
    expect(verified.status).toBe(200);
    expect(verified.headers.get("X-Verified-Member-Id")).toBe("12");
    expect(verified.headers.get("Cache-Control")).toBe("no-store");
    expect(await verified.json()).toEqual(await legacy.json());
  });

  it("다른 회원의 프로필을 반환하지 않는다", async () => {
    session.mockReturnValue(member);
    const response = await get("13");
    expect(response.status).toBe(409);
    expect(response.headers.has("X-Verified-Member-Id")).toBe(false);
    const body = await response.json();
    expect(body.code).toBe("AUTH_MEMBER_CHANGED");
    expect(body).not.toHaveProperty(field);
  });

  it("세션과 역할을 먼저 확인한다", async () => {
    session.mockReturnValueOnce(null).mockReturnValueOnce({ ...member, role: "ADMIN" });
    expect((await get("invalid")).status).toBe(401);
    expect((await get("invalid")).status).toBe(403);
  });

  it("비어 있거나 유효하지 않은 헤더는 거절한다", async () => {
    session.mockReturnValue(member);
    await Promise.all(["", "012", "12, 12", "9223372036854775808"].map(async (value) => {
      const response = await get(value);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ code: "INVALID_REQUEST" });
    }));
  });
});

describe("배우 프로필 수정", () => {
  const path = origin + "/api/me/profile";
  const name = { key: "NAME", value: "배우 수정" };
  const update = (body: UpdateProfileRequest, memberId?: string) => {
    const headers = new Headers({ "Content-Type": "application/json" });
    if (memberId !== undefined) headers.set("X-Expected-Member-Id", memberId);
    return fetch(path, { method: "PATCH", headers, body: JSON.stringify(body) });
  };

  it.each([
    { reason: "회원 헤더가 없는 정보 변경", body: { answers: [name] }, memberId: undefined, status: 400, code: "INVALID_REQUEST" },
    { reason: "회원 헤더가 없는 정보 삭제와 사진 변경", body: { removeKeys: ["NAME"], photoLibrary: [] }, memberId: undefined, status: 400, code: "INVALID_REQUEST" },
    { reason: "잘못된 회원 번호", body: { answers: [name] }, memberId: "012", status: 400, code: "INVALID_REQUEST" },
    { reason: "다른 계정", body: { answers: [name] }, memberId: "11", status: 409, code: "AUTH_MEMBER_CHANGED" },
  ])("$reason 요청을 거부하고 저장값을 유지한다", async ({ body, memberId, status, code }) => {
    session.mockReturnValue({ role: "APPLICANT", memberId: 12, status: "ACTIVE" });
    const before = await (await fetch(path)).json();
    const response = await update(body, memberId);
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ code });
    expect(await (await fetch(path)).json()).toEqual(before);
  });

  it("로그인한 회원 번호로 정보를 수정한다", async () => {
    session.mockReturnValue({ role: "APPLICANT", memberId: 12, status: "ACTIVE" });
    const response = await update({ answers: [name] }, "12");
    expect(response.status).toBe(200);
    expect((await (await fetch(path)).json()).answers).toContainEqual(expect.objectContaining(name));
  });

  it.each(["photoLibrary", "videoLibrary"])("%s 전용 요청은 회원 헤더 없이도 처리한다", async (key) => {
    const response = await update({ [key]: [] });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ [key]: [] });
  });
});
