import { describe, expect, it } from "vitest";
import { formatKoreaDeadline, fromKoreaLocalInput, profileReviewExpiry, toKoreaLocalInput, validProfileReviewEnd } from "./korea-time";
import { emptyEventDraft, eventDraftProblem, writeOfEvent } from "./draft";

describe("한국 시각 입력", () => {
  it("보관 기한까지 네 자리 연도로 나타낼 수 있는 종료일만 허용한다", () => {
    expect(validProfileReviewEnd("9998-12-30")).toBe(true);
    expect(validProfileReviewEnd("9998-12-31")).toBe(false);
    expect(validProfileReviewEnd("2026-02-29")).toBe(false);
  });

  it("행사 종료일에서 30일·1년이 지난 다음 날의 한국 자정에 보유 기간이 끝난다", () => {
    expect(profileReviewExpiry("2026-12-25")).toEqual({
      retentionExpiresAt: "2027-01-24T15:00:00.000Z",
      improvementExpiresAt: "2027-12-25T15:00:00.000Z",
    });
    expect(profileReviewExpiry("2028-02-29")).toEqual({
      retentionExpiresAt: "2028-03-30T15:00:00.000Z",
      improvementExpiresAt: "2029-02-28T15:00:00.000Z",
    });
  });

  it("입력 칸 값을 한국 시각으로 보고 서버 시각과 오간다", () => {
    expect(fromKoreaLocalInput("2026-11-02T09:00")).toBe("2026-11-02T00:00:00.000Z");
    expect(toKoreaLocalInput("2026-11-02T00:00:00Z")).toBe("2026-11-02T09:00");
    expect(fromKoreaLocalInput("")).toBeNull();
    expect(fromKoreaLocalInput("2026-11-02")).toBeNull();
    expect(toKoreaLocalInput(null)).toBe("");
  });

  it("마감 시각을 요일과 오전·오후로 쓴다", () => {
    expect(formatKoreaDeadline("2026-11-02T00:00:00Z")).toBe("11월 2일(월) 오전 9:00");
    expect(formatKoreaDeadline("2026-11-09T09:30:00Z")).toBe("11월 9일(월) 오후 6:30");
  });
});

describe("이벤트 폼의 명함 제작 마감", () => {
  const ready = { ...emptyEventDraft(), title: "제목", body: "개요", registrationType: "GENERAL" as const };

  it("참가 신청서를 켠 글만 마감 시각을 보낸다", () => {
    expect(writeOfEvent({ ...ready, businessCardClosesAt: "2026-11-02T09:00" }).businessCardClosesAt).toBe("2026-11-02T00:00:00.000Z");
    expect(writeOfEvent({ ...ready, businessCardClosesAt: "" }).businessCardClosesAt).toBeNull();
    expect(writeOfEvent({ ...ready, registrationType: "EXTERNAL" as const, businessCardClosesAt: "2026-11-02T09:00" }).businessCardClosesAt).toBeNull();
  });

  it("마감 시각 형식이 틀리면 먼저 알려 준다", () => {
    expect(eventDraftProblem({ ...ready, businessCardClosesAt: "2026-11-02" })).toContain("명함 제작 마감");
    expect(eventDraftProblem({ ...ready, businessCardClosesAt: "2026-11-02T09:00" })).toBeNull();
  });
});
