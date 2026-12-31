"use client";

import { createContext, use, useEffect, useMemo, useState } from "react";
import { useAuthSession } from "@/components/auth/auth-session";
import { AuditionRequestError } from "@/features/auditions/api-client";
import { applicationFormSteps, applicationStepIndexIn, applicationStepProgress } from "@/features/applications/application-form";
import { applicationStepIssue, applicationStepIssues } from "@/features/applications/application-form-state";
import type { ApplicationStepIssue, SubmissionState } from "@/features/applications/application-form-state";
import { createApplicationSubmission } from "@/features/applications/submission-api";
import { ApplicationPhotoReadError } from "@/features/applications/submission-v1";
import { deletePublicApplicationDraft } from "@/features/applications/public-application-draft-store";
import { buildTypedApplicationAuthReturnTo } from "@/features/auth/return-to";
import { reportError } from "@/features/monitoring/report-error";

import { ANALYTICS_RELOAD_REQUEST } from "@/features/analytics/consent";
import { trackAnalyticsEvent } from "@/features/analytics/events";
import type { EditableSection, PublicApplicationActions, PublicApplicationContextValue, PublicApplicationProviderProps, PublicApplicationState, SubmissionReceipt } from "./public-application-context-types";
import { usePublicApplicationDraft } from "./use-public-application-draft";
import { usePublicApplicationRoute } from "./use-public-application-route";

const PublicApplicationContext = createContext<PublicApplicationContextValue | null>(null);

export function usePublicApplication() {
  const value = use(PublicApplicationContext);
  if (!value) throw new Error("PublicApplicationProvider 안에서 사용해 주세요.");
  return value;
}

export function PublicApplicationProvider({
  applicationType,
  postingId,
  postingSnapshotVersion,
  fields,
  performanceTitle,
  postingTitle,
  companyName,
  roleIds: initialRoleIds,
  roleName,
  authenticated,
  authChecking,
  onBack,
  prefill,
  initialRoute,
  children,
}: PublicApplicationProviderProps) {
  const { session } = useAuthSession();
  const steps = useMemo(() => applicationFormSteps(fields), [fields]);
  const [receipt, setReceipt] = useState<SubmissionReceipt | null>(null);
  const draft = usePublicApplicationDraft({
    memberId: session?.memberId,
    postingId,
    fields,
    prefill,
    initialRoleIds,
    initialStepIndex: applicationStepIndexIn(steps, initialRoute),
    initialReviewing: initialRoute === "review",
    stepCount: steps.length,
    submitted: receipt !== null,
  });
  const {
    stepIndex, setStepIndex, values, setValues, photos, setPhotos, videoUrl, setVideoUrl,
    noCareer, setNoCareer, careers, setCareers, completedStepIndexes, setCompletedStepIndexes,
    reviewing, setReviewing, consent: privacyConsent, setConsent: setPrivacyConsent,
    thirdPartyConsent, setThirdPartyConsent, saveToProfile, setSaveToProfile, roleIds,
  } = draft;
  const consent = privacyConsent && thirdPartyConsent;
  const [stepErrors, setStepErrors] = useState<Readonly<Record<number, Readonly<Record<string, string>>>>>({});
  const [mediaError, setMediaError] = useState("");
  // 검토 화면에서 한 항목만 고치러 들어왔는지. 그렇다면 남은 단계를 다시 거치지 않고 검토로 돌려보낸다.
  const [returnToReview, setReturnToReview] = useState(false);
  const [leaveConfirmationOpen, setLeaveConfirmationOpen] = useState(false);
  const [submissionState, setSubmissionState] = useState<SubmissionState>("IDLE");
  const [submissionError, setSubmissionError] = useState("");

  useEffect(() => {
    if (!draft.hasUnsavedChanges) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const keepDraft = (event: Event) => event.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener(ANALYTICS_RELOAD_REQUEST, keepDraft);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener(ANALYTICS_RELOAD_REQUEST, keepDraft);
    };
  }, [draft.hasUnsavedChanges]);

  const validationIssue = (index: number) => applicationStepIssue({
    step: steps[index]!, photos, videoUrl, noCareer, careers, values,
  });
  const validationIssues = (index: number) => applicationStepIssues({
    step: steps[index]!, photos, videoUrl, noCareer, careers, values,
  });
  const errorsOf = (issues: readonly { fieldId: string; message: string }[]) =>
    Object.fromEntries(issues.map((issue) => [issue.fieldId, issue.message]));
  const maxReachedStepIndex = Math.min(
    steps.length - 1,
    completedStepIndexes.length ? Math.max(...completedStepIndexes) + 1 : 0,
  );
  const updateRoute = usePublicApplicationRoute({
    applicationType, postingId, roleIds, steps, stepIndex, reviewing, completedStepIndexes,
    maxReachedStepIndex, storageReady: draft.storageReady, profilePrefilled: Boolean(prefill), setStepIndex, setReviewing,
  });
  const reviewIssues = steps.flatMap((step, index) => {
    const issue = validationIssue(index);
    return issue ? [{ section: (steps[index]?.fields.find((field) => field.id === issue.fieldId || issue.fieldId.startsWith(`${field.id}.`))?.section ?? step.sections[0]) as EditableSection, fieldId: issue.fieldId, title: step.title, message: issue.message }] : [];
  });

  const clearStepError = (index: number) => setStepErrors((current) => {
    if (!current[index]) return current;
    const remaining = { ...current };
    delete remaining[index];
    return remaining;
  });

  /**
   * 오류는 항목 단위로 붙지만 값의 키는 더 잘게 나뉜다.
   * 영상은 요구사항마다(VIDEO.req-1) 오류가 붙고, 키·몸무게와 외부 링크는 묶음 이름(BODY, LINK)에 붙는다.
   * 그래서 정확히 같은 키와 앞부분 키를 함께 지운다.
   */
  const clearFieldError = (fieldId: string) => setStepErrors((current) => {
    const stepFieldErrors = current[stepIndex];
    const groupId = fieldId.split(".")[0]!;
    if (!stepFieldErrors?.[fieldId] && !stepFieldErrors?.[groupId]) return current;
    const remaining = { ...stepFieldErrors };
    delete remaining[fieldId];
    delete remaining[groupId];
    return { ...current, [stepIndex]: remaining };
  });

  const focusIssue = (issue: ApplicationStepIssue) => {
    window.requestAnimationFrame(() => {
      const field = document.getElementById(`application-field-${issue.fieldId}`);
      const control = field?.querySelector<HTMLElement>('[aria-invalid="true"]:not([disabled])')
        ?? field?.querySelector<HTMLElement>("input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])");
      (control ?? field)?.scrollIntoView({ behavior: "smooth", block: "center" });
      control?.focus({ preventScroll: true });
    });
  };

  const moveStep = (index: number) => {
    if (index < 0 || index >= steps.length || index > maxReachedStepIndex) return;
    setMediaError("");
    setReturnToReview(false);
    setStepIndex(index);
    setReviewing(false);
    updateRoute(steps[index]!.key);
  };

  const nextStep = () => {
    const issues = validationIssues(stepIndex);
    if (issues.length) {
      setStepErrors((current) => ({ ...current, [stepIndex]: errorsOf(issues) }));
      focusIssue(issues[0]!);
      return;
    }
    clearStepError(stepIndex);
    if (!completedStepIndexes.includes(stepIndex)) {
      trackAnalyticsEvent("application_step_complete", { step_name: steps[stepIndex]!.key, step_number: stepIndex + 1, step_count: steps.length });
    }
    setCompletedStepIndexes((current) => current.includes(stepIndex) ? current : [...current, stepIndex]);
    if (returnToReview || stepIndex === steps.length - 1) {
      setReturnToReview(false);
      setReviewing(true);
      updateRoute("review");
    } else {
      setStepIndex(stepIndex + 1);
      updateRoute(steps[stepIndex + 1]!.key);
    }
  };

  const validateField = (fieldId: string) => {
    const message = validationIssues(stepIndex).find((issue) => issue.fieldId === fieldId)?.message ?? "";
    setStepErrors((current) => {
      const stepFieldErrors = { ...(current[stepIndex] ?? {}) };
      if (message) stepFieldErrors[fieldId] = message;
      else delete stepFieldErrors[fieldId];
      return { ...current, [stepIndex]: stepFieldErrors };
    });
  };

  const editSection = (section: EditableSection, fieldId?: string) => {
    if (submissionState === "SUBMITTING") return;
    const index = steps.findIndex((item) => item.sections.includes(section));
    if (index >= 0) {
      const issue = fieldId ? validationIssue(index) : null;
      setReviewing(false);
      moveStep(index);
      setReturnToReview(true);
      if (issue) {
        setStepErrors((current) => ({ ...current, [index]: errorsOf(validationIssues(index)) }));
        focusIssue(issue);
      } else {
        window.requestAnimationFrame(() => document.querySelector<HTMLElement>("#application-step-content input:not([type=file]):not([disabled]), #application-step-content select:not([disabled]), #application-step-content textarea:not([disabled]), #application-step-content button:not([disabled])")?.focus());
      }
    }
  };

  const requestBack = () => {
    if (draft.hasUnsavedChanges) {
      setLeaveConfirmationOpen(true);
      return;
    }
    onBack();
  };

  const submit = async (result: "SUCCESS" | "ERROR") => {
    if (submissionState === "SUBMITTING") return;
    if (!consent) {
      setSubmissionError("개인정보 수집·이용 동의가 필요합니다.");
      window.requestAnimationFrame(() => document.getElementById("application-consent")?.focus());
      return;
    }
    if (!authenticated) {
      setSubmissionError("최종 제출하려면 소셜 로그인이 필요합니다.");
      window.requestAnimationFrame(() => document.getElementById("application-auth-actions")?.focus());
      return;
    }
    const invalidIndex = steps.findIndex((_, index) => validationIssue(index));
    if (invalidIndex >= 0) {
      const issue = validationIssue(invalidIndex)!;
      setReviewing(false);
      setStepIndex(invalidIndex);
      updateRoute(steps[invalidIndex]!.key);
      setStepErrors((current) => ({ ...current, [invalidIndex]: errorsOf(validationIssues(invalidIndex)) }));
      focusIssue(issue);
      return;
    }
    setSubmissionState("SUBMITTING");
    setSubmissionError("");
    if (result === "ERROR") {
      setSubmissionState("ERROR");
      setSubmissionError("지원서를 접수하지 못했어요. 잠시 후 다시 시도해 주세요.");
      trackAnalyticsEvent("application_submit_error", { error_code: "simulated_error" });
      return;
    }
    try {
      const response = await createApplicationSubmission({
        expectedMemberId: session?.memberId,
        applicationType,
        postingId,
        postingSnapshotVersion,
        fields,
        values,
        photos,
        videoUrl,
        careers,
        noCareer,
        roleIds,
        privacyConsent,
        thirdPartyConsent,
        saveToProfile,
      });
      setReceipt({
        submissionId: response.submissionId,
        submittedAt: response.submittedAt,
        profileSaved: response.profileSaved,
        profileCareerOverflowCount: response.profileCareerOverflowCount,
      });
      trackAnalyticsEvent("application_submit_success", { selected_role_count: roleIds.length, save_to_profile: saveToProfile, profile_saved: Boolean(response.profileSaved) });
      void deletePublicApplicationDraft(postingId).catch(() => undefined);
    } catch (cause) {
      console.error("[지원서 제출 실패]", cause);
      if (cause instanceof ApplicationPhotoReadError) {
        reportError(cause, { feature: "application", operation: "photo_upload" });
        const mediaIndex = steps.findIndex((step) => step.sections.includes("MATERIALS"));
        setPhotos((current) => current.map((photo) => photo.id === cause.photoId
          ? { ...photo, status: "ERROR", error: cause.message }
          : photo));
        setSubmissionState("ERROR");
        setSubmissionError("");
        setMediaError(cause.message);
        trackAnalyticsEvent("application_submit_error", { error_code: "client_error" });
        if (mediaIndex >= 0) {
          setReviewing(false);
          setReturnToReview(true);
          setStepIndex(mediaIndex);
          updateRoute(steps[mediaIndex]!.key);
          window.requestAnimationFrame(() => document
            .querySelector<HTMLElement>("#application-field-PHOTOS button:not([disabled])")
            ?.focus());
        }
        return;
      }
      if (cause instanceof AuditionRequestError && cause.status === 401) {
        trackAnalyticsEvent("application_submit_error", { error_code: "auth_expired" });
        const returnTo = encodeURIComponent(buildTypedApplicationAuthReturnTo(applicationType, postingId, roleIds));
        window.location.assign(`/login?returnTo=${returnTo}`);
        return;
      }
      const errorCode = cause instanceof AuditionRequestError
        ? cause.status >= 500 ? "server_error" : "client_error"
        : cause instanceof TypeError ? "network_error" : "unknown";
      if (errorCode !== "client_error") {
        reportError(cause, { feature: "application", operation: "submit", errorCode });
      }
      trackAnalyticsEvent("application_submit_error", { error_code: errorCode });
      setSubmissionState("ERROR");
      setSubmissionError(submissionErrorMessage(cause));
    }
  };

  const state: PublicApplicationState = {
    stepIndex, values, photos, videoUrl, noCareer, careers, fieldErrors: stepErrors[stepIndex] ?? {}, mediaError,
    stepProgress: applicationStepProgress({ steps, stepIndex, maxReachedStepIndex, completedStepIndexes, stepErrors }), reviewIssues,
    hasUnsavedChanges: draft.hasUnsavedChanges, leaveConfirmationOpen, reviewing, returnToReview, consent, privacyConsent, thirdPartyConsent, saveToProfile,
    draftSaveStatus: draft.saveStatus, draftSaveError: draft.saveError, draftLastSavedAt: draft.lastSavedAt,
    draftRestored: draft.restored, submissionState, submissionError, receipt,
  };
  const actions: PublicApplicationActions = {
    updateField: (id, value) => { setValues((current) => ({ ...current, [id]: value })); clearFieldError(id); },
    updatePhotos: (next) => { setPhotos(next); setMediaError(""); clearStepError(stepIndex); },
    updateVideo: (url) => { setVideoUrl(url); setMediaError(""); clearStepError(stepIndex); },
    reportMediaError: (error) => { setMediaError(error); clearStepError(stepIndex); },
    updateNoCareer: (value) => { setNoCareer(value); clearStepError(stepIndex); },
    updateCareers: (next) => { setCareers(next); clearStepError(stepIndex); },
    moveStep,
    nextStep,
    editSection,
    validateField,
    requestBack,
    cancelBack: () => setLeaveConfirmationOpen(false),
    confirmBack: () => { setLeaveConfirmationOpen(false); onBack(); },
    updateConsent: (value) => { setPrivacyConsent(value); setThirdPartyConsent(value); setSubmissionError(""); },
    updatePrivacyConsent: (value) => { setPrivacyConsent(value); setSubmissionError(""); },
    updateThirdPartyConsent: (value) => { setThirdPartyConsent(value); setSubmissionError(""); },
    updateSaveToProfile: (value) => setSaveToProfile(value),
    retryDraftSave: draft.retrySave,
    submit,
  };

  return <PublicApplicationContext value={{ state, actions, meta: { applicationType, postingId, postingSnapshotVersion, fields, steps, performanceTitle, postingTitle, companyName, roleIds, roleName, authenticated, authChecking, onBack, profileCareers: draft.profileCareers, prefillSummary: prefill ? { filledCount: prefill.filledCount, requiredCount: prefill.requiredCount, missingKeys: prefill.missingKeys } : undefined } }}>{children}</PublicApplicationContext>;
}

function submissionErrorMessage(cause: unknown) {
  if (cause instanceof AuditionRequestError) return cause.message;
  if (errorName(cause) === "NotFoundError" || isFetchFailure(cause)) {
    return "사진을 업로드하지 못했어요. 네트워크 상태를 확인한 뒤 다시 제출해 주세요.";
  }
  if (cause instanceof TypeError) return "지원서를 접수하지 못했어요. 잠시 후 다시 시도해 주세요.";
  return cause instanceof Error && cause.message
    ? cause.message
    : "지원서를 접수하지 못했어요. 잠시 후 다시 시도해 주세요.";
}

function isFetchFailure(cause: unknown) {
  return cause instanceof TypeError && /load failed|failed to fetch/i.test(cause.message);
}

function errorName(cause: unknown) {
  if (typeof cause !== "object" || cause === null || !("name" in cause)) return "";
  return typeof cause.name === "string" ? cause.name : "";
}
