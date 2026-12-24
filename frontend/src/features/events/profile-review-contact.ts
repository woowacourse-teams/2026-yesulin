import type { BackendProfileResponse } from "@/features/applicants/profile-contract";
import { applicantProfileApiEnabled } from "@/features/applicants/profile-mode";
import type { ApplicantProfileResponse } from "@/features/applicants/types";
import { request } from "@/features/auditions/api-client";
import type { ProducerProfileResource } from "@/features/auditions/backend-resources";
import { reviewHeaders } from "./profile-review";

export type ReviewContact = { name: string; phone: string; email: string };

export class ReviewAccountChanged extends Error {}

function verifyContactOwner(expectedMemberId: number) {
  return (headers: Headers) => {
    const verified = headers.get("X-Verified-Member-Id");
    if (!verified) throw new Error("회원 확인 정보가 없습니다.");
    if (verified !== String(expectedMemberId)) throw new ReviewAccountChanged();
  };
}

export async function getReviewContact(
  role: "APPLICANT" | "PRODUCER", expectedMemberId: number, signal: AbortSignal,
): Promise<ReviewContact> {
  const init = { signal, cache: "no-store", headers: reviewHeaders({ expectedMemberId }) } as const;
  const verify = verifyContactOwner(expectedMemberId);
  if (role === "PRODUCER") {
    const profile = await request<ProducerProfileResource>("/v1/producers/me", init, verify);
    return { name: profile.contactName ?? "", phone: profile.phone ?? "", email: profile.email ?? "" };
  }
  if (!applicantProfileApiEnabled) {
    const profile = await request<ApplicantProfileResponse>("/me/profile", init, verify);
    return mockApplicantContact(profile);
  }
  const { basicInformation } = await request<BackendProfileResponse>("/v1/applicants/me/profile", init, verify);
  const { name, phone, email } = basicInformation;
  return { name: name ?? "", phone: phone ?? "", email: email ?? "" };
}

function mockApplicantContact({ answers }: ApplicantProfileResponse) {
  function answer(key: string) {
    const value = answers.find((item) => item.key === key)?.value;
    if (typeof value === "string") return value;
    return "";
  }
  return { name: answer("NAME"), phone: answer("PHONE"), email: answer("EMAIL") };
}

export function contactError(field: keyof ReviewContact, raw: string) {
  const value = raw.trim();
  if (field === "name" && (!value || value.length > 50 || /\p{Cc}/u.test(value))) {
    return "이름을 50자 이내로 입력해 주세요.";
  }
  if (field === "phone" && (!/^[0-9 -]{10,20}$/.test(value) || !/^01[016789]\d{7,8}$/.test(value.replace(/\D/g, "")))) {
    return "휴대폰 번호를 확인해 주세요.";
  }
  if (field === "email" && (value.length > 254 || /\p{Cc}/u.test(value) || !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(value))) {
    return "이메일 주소를 확인해 주세요.";
  }
}
