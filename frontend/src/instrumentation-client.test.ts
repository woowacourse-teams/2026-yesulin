import type { BrowserOptions } from "@sentry/nextjs";
import { afterEach, expect, it, vi } from "vitest";

const envelopes: unknown[] = [];

const memoryTransport: BrowserOptions["transport"] = () => ({
  send: async (envelope) => {
    envelopes.push(envelope);
    return { statusCode: 200 };
  },
  flush: async () => true,
});

async function startMonitoring() {
  vi.stubGlobal("fetch", async () => new Response(null, { status: 200 }));
  const sdk = await import("@sentry/browser");
  vi.doMock("@sentry/nextjs", () => ({
    captureRouterTransitionStart: vi.fn(),
    browserTracingIntegration: sdk.browserTracingIntegration,
    init: (options: BrowserOptions) => sdk.init({
      defaultIntegrations: [...sdk.getDefaultIntegrations(options), sdk.browserTracingIntegration()],
      ...options,
      dsn: "https://example@example.invalid/1",
      enabled: true,
      tracesSampleRate: 1,
      transport: memoryTransport,
    }),
  }));
  await import("./instrumentation-client");
  return sdk;
}

afterEach(async () => {
  await (await import("@sentry/browser")).close();
  vi.doUnmock("@sentry/nextjs");
  vi.unstubAllGlobals();
});

it("성능 추적과 오류 기록에서 저장소 서명과 파일 키를 제외하고 일반 API 요청은 유지한다", async () => {
  const sdk = await startMonitoring();
  const signed = "https://storage.invalid/bucket/photo-key?X-Amz-Signature=test-signature";
  const privatePdf = "https://storage.invalid/private/event-profile-reviews/profile-key.pdf";
  await sdk.startSpan({ name: "registration", op: "navigation" }, async () => {
    await fetch(signed, { method: "PUT" });
    await fetch(privatePdf + "?X-Amz-Signature=test-signature", { method: "PUT" });
    await fetch(privatePdf, { method: "PUT" });
    await fetch("/api/v1/events?filter=test-query");
    sdk.startSpan({ name: "manual", attributes: { "url.full": signed } }, () => {});
    sdk.captureEvent({
      message: "upload diagnostics",
      request: { url: signed, query_string: "test-query" },
      exception: { values: [{ type: "TypeError", value: "Failed to fetch " + signed }] },
    });
  });
  await sdk.flush(2000);

  const sent = JSON.stringify(envelopes);
  expect(sent).toContain("upload diagnostics");
  expect(sent).toContain("http.client");
  expect(sent).toContain('"category":"fetch"');
  expect(sent).toContain("/api/v1/events");
  expect(sent).not.toMatch(/photo-key|profile-key|test-signature|test-query/);
});
