import type { DocumentPreviewStatus } from "@/features/pdf-extractions/types";
export type ReviewKey = string | number;

export type MatchStatus = "WAITING" | "MATCHED" | "NEEDS_CHECK";
export type ReviewDecision = "PENDING" | "PASS" | "FAIL" | "HOLD";
export type DecisionFilter = ReviewDecision;

/** 대기와 보류는 별도로 모아 본다. 다음 지원자 이동은 결정을 바꾸지 않는다. */
export function matchesDecision(entry: Pick<ReviewEntry, "decision">, filter: DecisionFilter) {
  return entry.decision === filter;
}

export type ReviewSummary = {
  readonly id: ReviewKey;
  readonly title: string;
  readonly createdAt: string;
  readonly roleCount: number;
  readonly entryCount: number;
};

export type ReviewRole = { readonly id: ReviewKey; readonly name: string };

export type ReviewEntry = {
  readonly id: ReviewKey;
  readonly jobId: string;
  readonly originalFilename: string;
  readonly title?: string;
  readonly applicantName: string | null;
  readonly roleId: ReviewKey | null;
  readonly matchStatus: MatchStatus;
  readonly matchEvidence: string | null;
  readonly memo: string | null;
  readonly decision: ReviewDecision;
  readonly previewStatus?: DocumentPreviewStatus;
  readonly processingStatus?: "UPLOADING" | "EXTRACTING" | "ENRICHING" | "READY" | "NEEDS_REVIEW" | "FAILED";
};

export function reviewEntryTitle(entry: Pick<ReviewEntry, "title" | "originalFilename">): string {
  if (entry.title?.trim()) return entry.title;
  return entry.originalFilename;
}

export function reviewContactName(entry: Pick<ReviewEntry, "title" | "originalFilename" | "applicantName">): string {
  if (entry.title?.trim() && entry.title !== entry.originalFilename) return entry.title;
  return entry.applicantName ?? "";
}

export type ReviewDetail = {
  readonly acceptedFileExtensions?: readonly string[];
  readonly id: ReviewKey;
  readonly title: string;
  readonly createdAt: string;
  readonly roles: readonly ReviewRole[];
  readonly entries: readonly ReviewEntry[];
};

export type ReviewProgress = {
  readonly total: number;
  readonly uploading: number;
  readonly waiting: number;
  readonly completed: number;
  readonly partial: number;
  readonly failed: number;
  /** 실패·일부 완료도 처리 종료에 포함한다. 브라우저의 아직 미접수 파일은 포함하지 않는다. */
  readonly complete: boolean;
  readonly preview?: { readonly pending: number; readonly ready: number; readonly failed: number; readonly running?: number; readonly attention?: number };
  readonly pdf?: { readonly uploading: number; readonly queued: number; readonly completed: number; readonly partial: number; readonly failed: number };
  readonly ai?: { readonly notQueued: number; readonly pending: number; readonly running: number; readonly completed: number; readonly failed: number; readonly skipped: number };
};

export const applicantProcessingLabels = { UPLOADING: "업로드 확인 중", EXTRACTING: "이미지 추출 중", ENRICHING: "지원자 분석 중", READY: "정리 완료", NEEDS_REVIEW: "원본 확인 필요", FAILED: "추출 실패" } as const;

export const matchStatusLabels: Record<MatchStatus, string> = {
  WAITING: "내용 정리 중", MATCHED: "배역 배정됨", NEEDS_CHECK: "미배정",
};

export const decisionLabels: Record<ReviewDecision, string> = {
  PENDING: "미검토", PASS: "합격", FAIL: "불합격", HOLD: "보류",
};

export const decisionOptions = Object.keys(decisionLabels) as ReviewDecision[];

export type EntryFilter = "ALL" | "WAITING" | "NEEDS_CHECK" | { readonly roleId: ReviewKey };

export const sameKey = (a: ReviewKey | null | undefined, b: ReviewKey | null | undefined) =>
  a != null && b != null && String(a) === String(b);

export function entryFilterKey(filter: EntryFilter) {
  if (typeof filter === "object") return String(filter.roleId);
  return filter;
}

/** 배역 ID로 수동 배정 여부를 구분한다. */
export function matchesFilter(entry: ReviewEntry, filter: EntryFilter) {
  if (filter === "ALL") return true;
  if (filter === "NEEDS_CHECK") return entry.roleId == null;
  if (filter === "WAITING") return entry.matchStatus === filter;
  return sameKey(entry.roleId, filter.roleId);
}

/** 배역 입력란은 쉼표·줄바꿈 단위다. 공백만 있는 줄은 버리고 같은 이름은 오류로 돌려준다. */
export function parseRoleLines(text: string): { readonly roles: string[]; readonly duplicate: string | null } {
  const roles = text.split(/[,\r\n]+/).map(line => line.trim()).filter(Boolean);
  const duplicate = roles.find((role, index) => roles.indexOf(role) !== index) ?? null;
  return { roles, duplicate };
}
