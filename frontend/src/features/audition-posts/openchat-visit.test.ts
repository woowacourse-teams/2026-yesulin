import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ANALYTICS_CONSENT_STORAGE_KEY } from "@/features/analytics/consent";
import { request } from "@/features/auditions/api-client";
import { recordAuditionPostView } from "./api";
import { isOpenChatSource } from "./openchat-reminder-tag";
import { cleanOpenChatSource, OPENCHAT_COUNTED_PREFIX, openChatPostKey, recordOpenChatVisit } from "./openchat-visit";

vi.mock("@/features/auditions/api-client", () => ({ request: vi.fn() }));

let values: Map<string, string>;
let storage: Storage;
let replaceState: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(request).mockImplementation(async (_path, _init, onSuccess) => {
    onSuccess?.(new Headers({ "X-Audition-View-Source": "kakao" }));
    return undefined as never;
  });
  values = new Map();
  storage = {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { values.set(key, value); }),
    removeItem: vi.fn((key: string) => { values.delete(key); }),
  } as unknown as Storage;
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => values.get(key),
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
  replaceState = vi.fn();
  vi.stubGlobal("window", {
    localStorage: storage,
    location: { href: "https://yesulin.art/posts/123?src=kakao_openchat&other=1#role" },
    history: { state: { next: "router-state" }, replaceState },
  });
});

afterEach(() => vi.unstubAllGlobals());

describe("오픈채팅방 링크 방문 기록", () => {
  it("같은 공고를 다시 열면 브라우저 표시로 중복 전송을 막고 다른 공고는 센다", async () => {
    await recordOpenChatVisit({ kind: "post", id: "123" });
    await recordOpenChatVisit({ kind: "post", id: "123" });
    await recordOpenChatVisit({ kind: "post", id: "456" });
    expect(request).toHaveBeenCalledTimes(2);
    expect(values.get(`${OPENCHAT_COUNTED_PREFIX}post:123`)).toBe("1");
    expect(request).toHaveBeenNthCalledWith(1, "/v1/public/audition-posts/123/openchat-visits", {
      method: "POST", signal: expect.any(AbortSignal),
    });
  });

  it("같은 화면에서 요청이 겹쳐도 먼저 표시해 중복을 줄인다", async () => {
    await Promise.all([recordOpenChatVisit({ kind: "post", id: "123" }), recordOpenChatVisit({ kind: "post", id: "123" })]);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("요청 중 effect가 다시 실행되면 같은 요청이 끝날 때까지 기다린다", async () => {
    let complete!: () => void;
    vi.mocked(request).mockReturnValueOnce(new Promise<void>((resolve) => { complete = resolve; }));
    const first = recordOpenChatVisit({ kind: "post", id: "123" });
    const secondFinished = vi.fn();
    const second = recordOpenChatVisit({ kind: "post", id: "123" }).then(secondFinished);
    await Promise.resolve();
    expect(secondFinished).not.toHaveBeenCalled();
    complete();
    await Promise.all([first, second]);
    expect(secondFinished).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledOnce();
  });

  it("OTR 경유 링크와 가져온 공고에 같은 중복 표시를 쓴다", async () => {
    const key = openChatPostKey("7", "https://otr.co.kr/audition/?vid=22310");
    await recordOpenChatVisit({ kind: "otr", id: "22310" });
    await recordOpenChatVisit({ kind: "post", id: "7", dedupKey: key });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("기록 실패 때는 표시를 지워 다음 방문에서 재시도한다", async () => {
    vi.mocked(request).mockRejectedValueOnce(new Error("network"));
    await expect(recordOpenChatVisit({ kind: "post", id: "123" })).rejects.toThrow("network");
    expect(values.has(`${OPENCHAT_COUNTED_PREFIX}post:123`)).toBe(false);
    await recordOpenChatVisit({ kind: "post", id: "123" });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("분석을 끄면 표시를 저장하거나 방문을 보내지 않는다", async () => {
    values.set(ANALYTICS_CONSENT_STORAGE_KEY, "denied");
    await recordOpenChatVisit({ kind: "post", id: "123" });
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it("저장소가 막혀 있으면 반복 방문을 계속 세지 않도록 생략한다", async () => {
    vi.mocked(storage.setItem).mockImplementation(() => { throw new Error("blocked"); });
    await recordOpenChatVisit({ kind: "post", id: "123" });
    expect(request).not.toHaveBeenCalled();
  });

  it("브라우저 표시를 지우면 다시 집계될 수 있다", async () => {
    await recordOpenChatVisit({ kind: "post", id: "123" });
    values.clear();
    await recordOpenChatVisit({ kind: "post", id: "123" });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("원문 없는 공고나 다른 사이트 주소는 공고 번호로 중복을 구분한다", () => {
    expect(openChatPostKey("7", null)).toBe("post:7");
    expect(openChatPostKey("7", "https://example.com/?vid=123")).toBe("post:7");
    expect(openChatPostKey("7", "bad-url")).toBe("post:7");
  });
});

describe("공유용 출처 표시 정리", () => {
  it("다른 쿼리와 fragment, 라우터 상태를 보존한다", () => {
    cleanOpenChatSource("123");
    expect(replaceState).toHaveBeenCalledWith({ next: "router-state" }, "", "/posts/123?other=1#role");
  });

  it("리마인드 표시만 정리하고 유효하지 않은 다른 캠페인은 보존한다", () => {
    window.location.href = "https://yesulin.art/posts/123?src=kakao_openchat&utm_campaign=deadline_reminder_20261127_d1&other=1#role";
    cleanOpenChatSource("123");
    expect(replaceState).toHaveBeenLastCalledWith({ next: "router-state" }, "", "/posts/123?other=1#role");

    window.location.href = "https://yesulin.art/posts/123?src=kakao_openchat&utm_campaign=other-campaign";
    cleanOpenChatSource("123");
    expect(replaceState).toHaveBeenLastCalledWith({ next: "router-state" }, "", "/posts/123?utm_campaign=other-campaign");
  });

  it("기록 중 다른 공고로 이동했으면 새 주소를 바꾸지 않는다", () => {
    cleanOpenChatSource("456");
    expect(replaceState).not.toHaveBeenCalled();
  });

  it("다른 유입 출처는 지우지 않는다", () => {
    window.location.href = "https://yesulin.art/posts/123?src=other";
    cleanOpenChatSource("123");
    expect(replaceState).not.toHaveBeenCalled();
  });
});

describe("공개 공고 조회와 카카오 유입", () => {
  const views = "/v1/public/audition-posts/123/views";
  const tabKey = "yesulin:audition-post-viewed:123";
  const chatKey = "otr:123";
  const visit = () => recordAuditionPostView(123, chatKey);

  it("첫 알림 클릭과 겹친 effect는 한 POST로 집계하고 같은 탭에서는 다시 보내지 않는다", async () => {
    await Promise.all([visit(), visit()]);
    expect(await visit()).toBe(false);
    expect(request).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledWith(views + "?src=kakao", { method: "POST" }, expect.any(Function));
  });

  it("다른 탭에서 알림을 다시 열면 조회만 보낸다", async () => {
    await visit();
    values.delete(tabKey);
    expect(await visit()).toBe(true);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenLastCalledWith(views, { method: "POST" });
  });

  it("같은 탭의 일반 조회 뒤 첫 알림이면 유입만 기록한다", async () => {
    await recordAuditionPostView(123);
    expect(request).toHaveBeenCalledWith(views, { method: "POST" });
    expect(await visit()).toBe(false);
    await visit();
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenLastCalledWith("/v1/public/audition-posts/123/openchat-visits",
      { method: "POST", signal: expect.any(AbortSignal) });
  });

  it("분석을 거부하면 조회만 보내고 유입 표시는 남기지 않는다", async () => {
    values.set(ANALYTICS_CONSENT_STORAGE_KEY, "denied");
    await visit();
    expect(request).toHaveBeenCalledWith(views, { method: "POST" });
    expect(values.has(OPENCHAT_COUNTED_PREFIX + chatKey)).toBe(false);
  });

  it("로컬 저장소를 쓸 수 없어도 조회는 보낸다", async () => {
    vi.mocked(storage.setItem).mockImplementation(() => { throw new Error("blocked"); });
    await visit();
    expect(request).toHaveBeenCalledWith(views, { method: "POST" });
  });

  it("통합 요청 실패 후 두 표시를 지우고 다음 방문 때 다시 집계한다", async () => {
    vi.mocked(request).mockRejectedValueOnce(new Error("network"));
    await expect(visit()).rejects.toThrow("network");
    expect(values.has(OPENCHAT_COUNTED_PREFIX + chatKey)).toBe(false);
    expect(values.has(tabKey)).toBe(false);
    await visit();
    expect(request).toHaveBeenLastCalledWith(views + "?src=kakao", { method: "POST" }, expect.any(Function));
  });

  it("구버전 서버면 조회는 한 번만 보내고 유입 전용 요청으로 보완한다", async () => {
    vi.mocked(request).mockResolvedValueOnce(undefined);
    expect(await visit()).toBe(true);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenLastCalledWith("/v1/public/audition-posts/123/openchat-visits",
      { method: "POST", signal: expect.any(AbortSignal) });
    expect(await visit()).toBe(false);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("기존 OTR 링크에서 센 유입을 합산 요청으로 다시 보내지 않는다", async () => {
    await recordOpenChatVisit({ kind: "otr", id: "123" });
    await visit();
    expect(request).toHaveBeenLastCalledWith(views, { method: "POST" });
  });

  it("신규 주소와 기존 알림 링크만 인식한다", () => {
    expect(isOpenChatSource("kakao")).toBe(true);
    expect(isOpenChatSource("kakao_openchat")).toBe(true);
    expect(isOpenChatSource(["kakao", "other"])).toBe(false);
    expect(isOpenChatSource("other")).toBe(false);
    window.location.href = "https://yesulin.art/posts/123?src=kakao&other=1#role";
    cleanOpenChatSource("123");
    expect(replaceState).toHaveBeenCalledWith({ next: "router-state" }, "", "/posts/123?other=1#role");
  });
});
