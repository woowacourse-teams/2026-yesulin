import { setupServer } from "msw/node";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { handlers } from "./handlers";

vi.mock("@/config/environment", () => ({
  frontendEnvironment: { apiMockingEnabled: true, applicantProfileApiEnabled: true },
}));

const origin = "https://example.test";
const base = "/api/v1/applicants/me/profile-imports";
const server = setupServer(...handlers);

beforeAll(() => {
  vi.stubGlobal("location", new URL(origin));
  vi.stubGlobal("fetch", async (request: Request) =>
    Response.json({ method: request.method, url: request.url, source: "backend" }));
  server.listen({ onUnhandledRequest: "error" });
});

afterAll(() => {
  server.close();
  vi.unstubAllGlobals();
});

it.each([
  ["POST", "/from-profile-review"],
  ["GET", ""],
  ["POST", "/uploads"],
  ["POST", "/actor-job/completion"],
  ["GET", "/actor-job"],
  ["POST", "/actor-job/photos"],
  ["DELETE", "/actor-job"],
])("MSW와 실제 배우 API를 함께 쓸 때 %s profile-imports%s도 서버로 전달한다", async (method, path) => {
  const url = origin + base + path;
  const response = await fetch(url, { method });
  expect(await response.json()).toEqual({ method, url, source: "backend" });
});
