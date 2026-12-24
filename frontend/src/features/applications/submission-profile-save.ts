import { mergeProfileCareers } from "@/features/applicants/profile-careers";
import { profileMemberHeaders, type BackendProfileResponse, type BackendProfileUpdateRequest } from "@/features/applicants/profile-contract";
import { applicantRequest } from "@/features/applicants/request";
import type { ApplicantInformation } from "./submission-v1";

const PROFILE_PATH = "/v1/applicants/me/profile";

/**
 * 제출 성공 후 이번 지원서의 기본·추가 정보를 재사용 프로필에 저장한다.
 * 값을 입력한 수집 필드만 덮어쓰고, 비워 둔 항목과 공고가 수집하지 않은 필드는
 * 기존 프로필 값을 유지한다. 경력은 기존 값과 장르를 보존하고 새 경력만 추가한다.
 * 사진·영상·커스텀 답변은 저장하지 않는다.
 */
export async function saveSubmissionInformationToProfile(
  submitted: ApplicantInformation, expectedMemberId: number | undefined,
): Promise<{ readonly skippedCareerCount: number }> {
  if (!expectedMemberId) throw new Error("프로필을 저장할 계정을 확인해 주세요.");
  const headers = profileMemberHeaders(expectedMemberId);
  const current = await applicantRequest<BackendProfileResponse>(PROFILE_PATH, { headers, cache: "no-store" });
  const merged = mergeProfileCareers(
    current.additionalInformation.careers.map((career) => ({ ...career, part: career.roleName })),
    submitted.additionalInformation.careers.map((career) => ({ ...career, part: career.roleName })),
  );
  const body: BackendProfileUpdateRequest = {
    basicInformation: mergeBasicInformation(current.basicInformation, submitted.basicInformation),
    additionalInformation: {
      ...mergeAdditionalInformation(current.additionalInformation, submitted.additionalInformation),
      careers: merged.careers.map((career) => ({
        year: career.year, month: career.month ?? null, title: career.title, roleName: career.part, genre: career.genre ?? null,
      })),
    },
  };
  await applicantRequest<BackendProfileResponse>(PROFILE_PATH, { method: "PATCH", headers, body: JSON.stringify(body) });
  return { skippedCareerCount: merged.skippedCareerCount };
}

function mergeBasicInformation(
  current: BackendProfileResponse["basicInformation"],
  submitted: ApplicantInformation["basicInformation"],
): BackendProfileUpdateRequest["basicInformation"] {
  return {
    name: submitted.name ?? current.name,
    height: submitted.height ?? current.height,
    weight: submitted.weight ?? current.weight,
    birthDate: submitted.birthDate ?? current.birthDate,
    gender: submitted.gender ?? current.gender,
    phone: submitted.phone ?? current.phone,
    email: submitted.email ?? current.email,
    address: submitted.address ?? current.address,
  };
}

function mergeAdditionalInformation(
  current: BackendProfileResponse["additionalInformation"],
  submitted: ApplicantInformation["additionalInformation"],
): BackendProfileUpdateRequest["additionalInformation"] {
  return {
    educationLevel: submitted.educationLevel ?? current.educationLevel,
    school: submitted.school ?? current.school,
    major: submitted.major ?? current.major,
    links: submitted.links.length ? submitted.links : current.links,
    nationality: submitted.nationality ?? current.nationality,
    coverLetter: submitted.coverLetter ?? current.coverLetter,
    specialty: submitted.specialty ?? current.specialty,
    hobbies: submitted.hobbies ?? current.hobbies,
    militaryServiceStatus: submitted.militaryServiceStatus ?? current.militaryServiceStatus,
    careers: current.careers,
  };
}
