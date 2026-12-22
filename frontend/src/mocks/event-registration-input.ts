import type { AdminEventRegistration } from "@/features/admin/types";
import { formatPhoneInput, registrationSnsProblem } from "@/features/events/registration-draft";
import {
  EVENT_ACTIVITY_FIELDS, EVENT_SNS_PLATFORMS, MAX_EVENT_AFFILIATION_LENGTH, MAX_EVENT_CURRENT_WORK_LENGTH,
  MAX_EVENT_SNS_HANDLE_LENGTH, MAX_REGISTRATION_CAREERS, MAX_REGISTRATION_INTRO,
  type EventRegistrationCareer, type EventRegistrationWrite,
} from "@/features/events/types";

const REQUEST_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

export type RegistrationInput = Omit<AdminEventRegistration,
  "id" | "createdAt" | "paymentStatus" | "paymentConfirmedAt" | "businessCard">;

function optionalText(value: unknown, max: number) {
  return value == null || (typeof value === "string" && value.length <= max);
}

function validCareer(career: EventRegistrationCareer) {
  return typeof career?.performedMonth === "string" && !!career.performedMonth.trim() && career.performedMonth.length <= 7
    && typeof career.workTitle === "string" && !!career.workTitle.trim() && career.workTitle.length <= 100
    && optionalText(career.role, 50);
}

function validCardFields(write: EventRegistrationWrite) {
  const fields = write.activityFields ?? [];
  const careers = write.careers ?? [];
  return optionalText(write.email, 254) && optionalText(write.snsHandle, MAX_EVENT_SNS_HANDLE_LENGTH)
    && (write.snsPlatform == null || EVENT_SNS_PLATFORMS.includes(write.snsPlatform))
    && optionalText(write.intro, MAX_REGISTRATION_INTRO) && optionalText(write.otherActivity, 50)
    && optionalText(write.photoUploadKey, 500) && validDate(write.birthDate)
    && Array.isArray(fields) && fields.length <= EVENT_ACTIVITY_FIELDS.length && fields.every((f) => EVENT_ACTIVITY_FIELDS.includes(f))
    && Array.isArray(careers) && careers.length <= MAX_REGISTRATION_CAREERS && careers.every(validCareer);
}

function validDate(value: string | null) {
  if (value == null) return true;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validRegistrationRequest(write: EventRegistrationWrite) {
  return (write.requestId == null || (typeof write.requestId === "string" && REQUEST_ID.test(write.requestId)))
    && ["ACTOR", "PRODUCER"].includes(write.participantType)
    && typeof write.name === "string" && !!write.name.trim() && write.name.length <= 50
    && typeof write.phone === "string" && !!write.phone.trim() && write.phone.length <= 20
    && typeof write.privacyAgreed === "boolean" && typeof write.businessCardRequested === "boolean"
    && typeof write.noCareer === "boolean" && optionalText(write.affiliation, MAX_EVENT_AFFILIATION_LENGTH)
    && optionalText(write.currentWork, MAX_EVENT_CURRENT_WORK_LENGTH) && validCardFields(write);
}

export function invalidCareerMonth(write: EventRegistrationWrite) {
  if (write.participantType !== "ACTOR" || !write.businessCardRequested) return false;
  return write.careers?.some((row) => !/^\d{4}-(0[1-9]|1[0-2])$/.test(row.performedMonth));
}

function normalizedPhone(phone: string) {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 10 || digits.length === 11) return formatPhoneInput(digits);
  return phone.trim();
}

function normalizedCareer({ performedMonth, workTitle, role }: EventRegistrationCareer) {
  return { performedMonth: performedMonth.trim(), workTitle: workTitle.trim(), role: role?.trim() || null };
}

export function registrationInput(write: EventRegistrationWrite, storage: string): RegistrationInput {
  const common: RegistrationInput = {
    participantType: write.participantType, name: write.name.trim(), phone: normalizedPhone(write.phone),
    businessCardRequested: false, affiliation: null, currentWork: null, email: null, birthDate: null, photoUrl: null,
    snsPlatform: null, snsHandle: null, activityFields: [], otherActivity: null, noCareer: false, careers: [], intro: null,
  };
  if (write.participantType === "PRODUCER") {
    return { ...common, affiliation: write.affiliation?.trim() || null, currentWork: write.currentWork?.trim() || null };
  }
  if (!write.businessCardRequested) return common;
  const activityFields = EVENT_ACTIVITY_FIELDS.filter((field) => write.activityFields?.includes(field));
  return {
    ...common, businessCardRequested: true, email: write.email?.trim() || null, birthDate: write.birthDate ?? null,
    photoUrl: (write.photoUploadKey?.trim() && `${storage}/${write.photoUploadKey}`) || null,
    snsHandle: write.snsHandle?.trim() || null, snsPlatform: write.snsPlatform ?? null, intro: write.intro?.trim() || null,
    activityFields, otherActivity: (activityFields.includes("OTHER") && write.otherActivity?.trim()) || null,
    noCareer: write.noCareer, careers: (write.careers ?? []).map(normalizedCareer),
  };
}

export function invalidRegistration(input: RegistrationInput, today: string): string | null {
  if (!/^01[016789]-\d{3,4}-\d{4}$/.test(input.phone)) return "휴대폰 번호를 확인해 주세요.";
  if (input.participantType === "PRODUCER" && !input.affiliation) return "소속을 입력해 주세요.";
  if (input.participantType === "PRODUCER" && !input.currentWork) return "지금 하고 계신 일을 입력해 주세요.";
  if (!input.businessCardRequested) return null;
  if (!/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(input.email ?? "")) return "이메일 주소를 확인해 주세요.";
  const snsProblem = registrationSnsProblem(input.snsPlatform, input.snsHandle);
  if (snsProblem) return snsProblem;
  if (!input.birthDate || input.birthDate < "1900-01-01" || input.birthDate > today) return "생년월일을 확인해 주세요.";
  if (!input.photoUrl) return "프로필 사진을 올려 주세요.";
  if (!input.activityFields.length) return "활동 분야를 하나 이상 골라 주세요.";
  if (input.activityFields.includes("OTHER") && !input.otherActivity) return "기타 분야를 입력해 주세요.";
  if (input.noCareer === Boolean(input.careers.length)) return "경력을 한 줄 이상 적거나 경력 없음을 골라 주세요.";
  return null;
}

export function sameRegistration(saved: AdminEventRegistration, submitted: RegistrationInput) {
  const fields = Object.keys(submitted) as (keyof RegistrationInput)[];
  return fields.every((field) => JSON.stringify(saved[field]) === JSON.stringify(submitted[field]));
}
