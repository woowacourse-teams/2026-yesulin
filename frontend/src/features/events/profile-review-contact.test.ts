import { afterEach, expect, it, vi } from "vitest";
import { getReviewContact, ReviewAccountChanged } from "./profile-review-contact";

const mode = vi.hoisted(() => ({ applicantProfileApiEnabled: true }));
vi.mock("@/features/applicants/profile-mode", () => mode);
vi.mock("@/features/monitoring/report-error", () => ({ reportError: vi.fn() }));

afterEach(() => {
  mode.applicantProfileApiEnabled = true;
  vi.unstubAllGlobals();
});

const contact = { name: "회원", email: "member@example.test", phone: "01012345678" };
const applicant = { basicInformation: contact };
const producer = { contactName: contact.name, email: contact.email, phone: contact.phone };
const mock = { answers: Object.entries(contact).map(([key, value]) => ({ key: key.toUpperCase(), value })) };

function reply(body: unknown, verified?: string) {
  const headers = new Headers();
  if (verified) headers.set("X-Verified-Member-Id", verified);
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(body, { headers }));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

it.each([
  ["APPLICANT", "/api/v1/applicants/me/profile", applicant],
  ["PRODUCER", "/api/v1/producers/me", producer],
  ["APPLICANT", "/api/me/profile", mock],
] as const)("%s %s 조회가 같은 회원으로 확인되면 연락처만 사용한다", async (role, path, body) => {
  mode.applicantProfileApiEnabled = path !== "/api/me/profile";
  const fetcher = reply(body, "42");
  const signal = new AbortController().signal;
  await expect(getReviewContact(role, 42, signal)).resolves.toEqual(contact);
  expect(fetcher).toHaveBeenCalledExactlyOnceWith(path, expect.objectContaining({
    cache: "no-store", signal, headers: expect.objectContaining({ "X-Expected-Member-Id": "42" }),
  }));
});

it.each(["APPLICANT", "PRODUCER"] as const)("%s 미검증 응답과 다른 회원의 응답은 자동 입력하지 않는다", async (role) => {
  const signal = new AbortController().signal;
  const body = { ...applicant, ...producer };
  reply(body);
  await expect(getReviewContact(role, 42, signal)).rejects.toThrow("회원 확인");
  reply(body, "43");
  await expect(getReviewContact(role, 42, signal)).rejects.toBeInstanceOf(ReviewAccountChanged);
});
