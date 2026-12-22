import { afterEach, describe, expect, it, vi } from "vitest";
import { AuditionRequestError } from "@/features/auditions/api-client";
import { reportError } from "@/features/monitoring/report-error";
import { registerForEvent, uploadEventRegistrationPhoto } from "./api";
import { emptyRegistrationDraft, writeOfRegistration } from "./registration-draft";

vi.mock("@/features/monitoring/report-error", () => ({ reportError: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

const registration = {
  ...writeOfRegistration({
    ...emptyRegistrationDraft(), participantType: "ACTOR", name: "신청자", phone: "01000000000", privacyAgreed: true,
  }),
  requestId: "ac4b3154-4bdc-4bad-86cb-8c6dea3fb233",
};

function registrationFetch(cookie = "XSRF-TOKEN=csrf") {
  vi.stubGlobal("document", { cookie });
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

describe("참가 신청 전송과 응답 확인", () => {
  afterEach(() => vi.useRealTimers());

  it("같은 신청을 다시 보내도 CSRF 쿠키를 새로 읽고 전송별 추적 번호를 따로 발급한다", async () => {
    const fetcher = registrationFetch();
    fetcher.mockImplementation(async () => Response.json({ id: 42 }, { status: 201 }));
    await expect(registerForEvent(2, registration)).resolves.toEqual({ id: 42 });
    document.cookie = "XSRF-TOKEN=next";
    await expect(registerForEvent(2, registration)).resolves.toEqual({ id: 42 });
    expect(fetcher).toHaveBeenCalledTimes(2);
    const headers = fetcher.mock.calls.map(([url, init]) => {
      expect(url).toBe("/api/v1/public/events/2/registrations");
      expect(init).toMatchObject({ method: "POST", credentials: "include", body: JSON.stringify(registration) });
      return new Headers(init?.headers);
    });
    expect(headers.map((header) => header.get("X-CSRF-Token"))).toEqual(["csrf", "next"]);
    const ids = headers.map((header) => header.get("X-Request-Id"));
    expect(ids.every(Boolean)).toBe(true);
    expect(new Set([...ids, registration.requestId]).size).toBe(3);
  });

  it.each([
    [200, '{"id":42}'], [202, '{"id":42}'], [204, null], [201, '{"id":'], [201, 'null'], [201, '{}'],
    [201, '{"id":"42"}'], [201, '{"id":0}'], [201, '{"id":-1}'], [201, '{"id":1.2}'], [201, '{"id":9007199254740992}'],
  ] as const)("상태 %s와 본문 %s는 완료로 처리하거나 자동 재전송하지 않는다", async (status, body) => {
    const fetcher = registrationFetch().mockResolvedValueOnce(new Response(body, { status }));
    await expect(registerForEvent(2, registration)).rejects.toThrow("신청 결과를 확인하지 못했어요.");
    expect(fetcher).toHaveBeenCalledOnce();
    const traceId = new Headers(fetcher.mock.calls[0][1]?.headers).get("X-Request-Id");
    expect(reportError).toHaveBeenCalledWith(expect.any(Error), {
      feature: "events", operation: "register_response", requestId: traceId, status,
    });
  });

  it("잘린 본문에 포함된 신청 내용을 오류 보고에 전달하지 않는다", async () => {
    registrationFetch().mockResolvedValueOnce(new Response(registration.requestId, { status: 201 }));
    await expect(registerForEvent(2, registration)).rejects.toThrow("신청 결과를 확인하지 못했어요.");
    expect(vi.mocked(reportError).mock.calls[0][0]).toEqual(new Error("신청 결과를 확인하지 못했어요."));
    expect(JSON.stringify(vi.mocked(reportError).mock.calls)).not.toContain(registration.requestId);
  });

  it.each([
    [409, "EVENT_REGISTRATION_REQUEST_MISMATCH"], [500, "EVENT_REGISTRATION_SAVE_FAILED"], [502, "EVENT_PHOTO_UNAVAILABLE"],
  ] as const)("명시적인 %s 응답의 오류 코드와 상태를 유지한다", async (status, code) => {
    const fetcher = registrationFetch().mockResolvedValueOnce(Response.json({ code, message: "신청 오류" }, { status }));
    const caught = await registerForEvent(2, registration).catch((error: unknown) => error);
    expect(caught).toBeInstanceOf(AuditionRequestError);
    expect(caught).toMatchObject({ status, code, message: "신청 오류" });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("CSRF 쿠키 준비 도중 이탈하면 후속 신청과 오류 보고를 중단한다", async () => {
    const controller = new AbortController();
    const fetcher = registrationFetch("").mockImplementation(() => new Promise<Response>(() => {}));
    const pending = registerForEvent(2, registration, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0][0]).toBe("/api/v1/sessions/current");
    expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(reportError).not.toHaveBeenCalled();
  });

  it("POST 중 이탈하면 늦게 도착한 성공 응답을 무시하고 타이머를 정리한다", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const fetcher = registrationFetch().mockImplementationOnce(async () => {
      controller.abort();
      return Response.json({ id: 42 }, { status: 201 });
    });
    await expect(registerForEvent(2, registration, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    await vi.runAllTimersAsync();
    expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(reportError).not.toHaveBeenCalled();
  });

  it("CSRF 준비부터 201 본문 대기까지 합쳐 15초로 제한하고 뒤늦게 온 본문을 무시한다", async () => {
    vi.useFakeTimers();
    const body = Promise.withResolvers<{ id: number }>();
    const response = Response.json({}, { status: 201 });
    vi.spyOn(response, "json").mockReturnValue(body.promise);
    const fetcher = registrationFetch("").mockImplementationOnce(() => new Promise((resolve) => {
      setTimeout(() => {
        document.cookie = "XSRF-TOKEN=issued";
        resolve(new Response(null));
      }, 4_000);
    })).mockResolvedValueOnce(response);
    const pending = expect(registerForEvent(2, registration)).rejects.toMatchObject({ name: "TimeoutError" });
    await vi.advanceTimersByTimeAsync(14_999);
    expect(response.json).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[1][1]?.signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(fetcher.mock.calls[1][1]?.signal?.aborted).toBe(true);
    body.resolve({ id: 4 });
    await vi.runAllTimersAsync();
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(reportError).toHaveBeenCalledOnce();
  });
});

const photo = () => new Blob(["jpeg"], { type: "image/jpeg" });
const prepared = () => Response.json({ uploadKey: "key", url: "https://storage.test/photo", method: "PUT", headers: { "Content-Type": "image/jpeg" } });

const prepareOnce = (key: string) => Response.json({
  uploadKey: key, url: `https://storage.test/${key}`, method: "PUT",
  headers: { "Content-Type": "image/jpeg", "If-None-Match": "*" },
});

describe("명함 사진 실제 업로드 연결", () => {
  it.each(["lost", 409, 412])("최초 PUT 결과가 %s이면 새 주소에 같은 사진을 보내고 새 키만 돌려준다", async (status) => {
    vi.stubGlobal("document", { cookie: "XSRF-TOKEN=csrf" });
    const fetcher = vi.fn().mockResolvedValueOnce(prepareOnce("first"));
    if (status === "lost") fetcher.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    if (typeof status === "number") fetcher.mockResolvedValueOnce(new Response(null, { status }));
    fetcher.mockResolvedValueOnce(prepareOnce("next")).mockResolvedValueOnce(new Response(null));
    vi.stubGlobal("fetch", fetcher);
    expect(await uploadEventRegistrationPhoto(2, photo())).toBe("next");
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(fetcher.mock.calls[2][0]).toBe(fetcher.mock.calls[0][0]);
    const [, first] = fetcher.mock.calls[1];
    expect(first.headers["If-None-Match"]).toBe("*");
    expect(fetcher.mock.calls[3][0]).toBe("https://storage.test/next");
    expect(fetcher.mock.calls[3][1].body).toBe(first.body);
    expect(fetcher.mock.calls[3][1].headers["If-None-Match"]).toBe("*");
  });

  it("재발급한 주소도 충돌하면 성공으로 처리하거나 세 번째 전송을 하지 않는다", async () => {
    vi.stubGlobal("document", { cookie: "XSRF-TOKEN=csrf" });
    const fetcher = vi.fn().mockResolvedValueOnce(prepareOnce("first")).mockResolvedValueOnce(new Response(null, { status: 412 }))
      .mockResolvedValueOnce(prepareOnce("next")).mockResolvedValueOnce(new Response(null, { status: 412 }));
    vi.stubGlobal("fetch", fetcher);
    await expect(uploadEventRegistrationPhoto(2, photo())).rejects.toMatchObject({ stage: "RETRY", httpStatus: 412 });
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it("오류 ID를 API에 보내고 signal을 업로드 요청과 저장소 PUT에 전달한다", async () => {
    vi.stubGlobal("document", { cookie: "XSRF-TOKEN=csrf" });
    const fetcher = vi.fn().mockResolvedValueOnce(prepared()).mockResolvedValueOnce(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetcher);
    const controller = new AbortController();
    expect(await uploadEventRegistrationPhoto(2, photo(), { signal: controller.signal, incidentId: "photo-test-id" })).toBe("key");
    expect(fetcher).toHaveBeenNthCalledWith(1, expect.stringContaining("photo-uploads"), expect.objectContaining({
      signal: controller.signal, headers: expect.objectContaining({ "X-Request-Id": "photo-test-id", "X-CSRF-Token": "csrf" }),
    }));
    expect(fetcher).toHaveBeenNthCalledWith(2, "https://storage.test/photo", expect.objectContaining({ signal: controller.signal, method: "PUT" }));
  });

  it("조건부 업로드도 403이면 재발급 없이 실패한다", async () => {
    vi.stubGlobal("document", { cookie: "XSRF-TOKEN=csrf" });
    const fetcher = vi.fn().mockResolvedValueOnce(prepareOnce("first")).mockResolvedValueOnce(new Response(null, { status: 403 }));
    vi.stubGlobal("fetch", fetcher);
    await expect(uploadEventRegistrationPhoto(2, photo())).rejects.toMatchObject({ stage: "PUT", httpStatus: 403 });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("두 번째 주소가 도착할 때 취소됐으면 다시 전송하지 않는다", async () => {
    vi.stubGlobal("document", { cookie: "XSRF-TOKEN=csrf" });
    const controller = new AbortController();
    const fetcher = vi.fn().mockResolvedValueOnce(prepareOnce("first")).mockRejectedValueOnce(new TypeError("Load failed"))
      .mockImplementationOnce(() => {
        controller.abort();
        return Promise.resolve(prepareOnce("next"));
      });
    vi.stubGlobal("fetch", fetcher);
    await expect(uploadEventRegistrationPhoto(2, photo(), { signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("CSRF 준비 중 취소하면 해당 요청도 중단하고 사진 업로드 요청을 보내지 않는다", async () => {
    vi.stubGlobal("document", { cookie: "" });
    const controller = new AbortController();
    const fetcher = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_, reject) => {
      init.signal!.addEventListener("abort", () => reject(init.signal!.reason), { once: true });
      controller.abort();
    }));
    vi.stubGlobal("fetch", fetcher);
    await expect(uploadEventRegistrationPhoto(2, photo(), { signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledWith("/api/v1/sessions/current", expect.objectContaining({ signal: controller.signal }));
    expect(reportError).not.toHaveBeenCalled();
  });

  it("PUT 중 취소하면 재전송이나 오류 보고를 하지 않는다", async () => {
    vi.stubGlobal("document", { cookie: "XSRF-TOKEN=csrf" });
    const controller = new AbortController();
    const fetcher = vi.fn().mockResolvedValueOnce(prepared()).mockImplementationOnce((_url: string, init: RequestInit) => {
      expect(init.signal).toBe(controller.signal);
      controller.abort();
      return Promise.reject(new DOMException("aborted", "AbortError"));
    });
    vi.stubGlobal("fetch", fetcher);
    await expect(uploadEventRegistrationPhoto(2, photo(), { signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(reportError).not.toHaveBeenCalled();
  });
});
