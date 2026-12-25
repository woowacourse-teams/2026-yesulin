import { HttpResponse } from "msw";
import { mockCurrentSession } from "./auth-handlers";

export function validMemberId(value: string | null) {
  return value !== null && /^[1-9]\d{0,18}$/.test(value)
    && (value.length < 19 || value <= "9223372036854775807");
}

function failure(status: number, code: string, message: string) {
  return HttpResponse.json({ code, message }, { status });
}

export function memberProfileResponse(request: Request, role: "APPLICANT" | "PRODUCER", profile: () => object) {
  const expected = request.headers.get("X-Expected-Member-Id");
  if (expected === null) return HttpResponse.json(profile());
  const session = mockCurrentSession();
  if (!session) return failure(401, "AUTH_UNAUTHENTICATED", "로그인이 필요합니다.");
  if (session.role !== role) return failure(403, "AUTH_FORBIDDEN", "권한이 없습니다.");
  if (!validMemberId(expected)) return failure(400, "INVALID_REQUEST", "요청 값을 확인해 주세요.");
  const verified = String(session.memberId);
  if (expected !== verified) return failure(409, "AUTH_MEMBER_CHANGED", "로그인 계정이 변경되었습니다.");
  return HttpResponse.json(profile(), { headers: { "X-Verified-Member-Id": verified, "Cache-Control": "no-store" } });
}
