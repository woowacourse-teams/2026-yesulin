import { LINK_PLACEMENTS, SOCIAL_PLATFORMS, type SocialLink } from "./home-landing";
import { ACQUISITION_CHANNELS, type AcquisitionChannel } from "./acquisition";
import { isReminderCampaign, type ReminderCampaign } from "@/features/audition-posts/openchat-reminder-tag";

const REVIEW_DOCUMENT_FORMATS = ["docx", "pptx", "hwp", "hwpx"] as const;
const REVIEW_PREVIEW_STATUSES = ["PENDING", "READY", "FAILED"] as const;

export function reviewPreviewStatus(value: unknown) {
  return REVIEW_PREVIEW_STATUSES.find(status => status === value);
}

export function reviewDocumentFormat(extension: unknown) {
  return REVIEW_DOCUMENT_FORMATS.find(format => format === extension);
}

/** PostHog에만 쓰는 계약. GA dataLayer에는 식별자를 전달하지 않는다. */
export type RecommendationSection = "popular" | "deadline";
export type RecommendationPlacement = "desktop_sidebar" | "mobile_top" | "mobile_bottom";

export type ProductProperties = Partial<SocialLink> & {
  recommendation_section?: RecommendationSection;
  recommendation_placement?: RecommendationPlacement;
  recommendation_rank?: number;
  recommendation_view_id?: string;
  recommendation_click_id?: string;
  recommended_post_id?: string;
  post_status?: "open" | "closed";
  banner_id?: "audition-alert" | "producer-partnership";
  document_format?: typeof REVIEW_DOCUMENT_FORMATS[number];
  preview_status?: typeof REVIEW_PREVIEW_STATUSES[number];
  pdf_open_source?: "review_detail" | "passed_contacts";
  review_action?: "open" | "decision_save" | "decision_undo" | "next" | "previous";
  input_method?: "button" | "shortcut";
  review_view?: "single" | "card" | "table" | "list";
  metric_version?: number;
  pending_count?: number;
  held_count?: number;
  final_count?: number;
  save_kind?: "decision" | "memo";
  processing_stage?: "extract" | "analyze";
  post_id?: string;
  show_id?: string;
  review_id?: string;
  item_id?: string;
  operation_id?: string;
  attachment_index?: number;
  attachment_kind?: "application_form" | "reference" | "unknown";
  has_application_form?: boolean;
  source?: "openchat" | "other";
  reminder_campaign?: ReminderCampaign;
  acquisition_channel?: AcquisitionChannel;
  attribution_version?: 1;
  workflow?: "actor_pdf" | "producer_pdf" | "standard" | "otr";
  step?: "upload" | "extract" | "apply" | "save";
  outcome?: "success" | "failure";
  error_code?: "upload" | "extract" | "network" | "unknown" | "unauthorized" | "forbidden" | "not_found" | "invalid_input" | "server";
  extraction_status?: string;
  duration_ms?: number;
  active_ms?: number;
  ticket_count?: number;
  capacity?: number;
  reserved_tickets?: number;
  cancelled_count?: number;
  reservation_count?: number;
  session_id?: string;
  eligible?: boolean;
  round?: number;
  total_count?: number;
  completed_count?: number;
  missing_field_count?: number;
  liked?: boolean;
  community_target?: "post" | "comment";
};

export const PRODUCT_EVENTS = [
  "site_visited", "social_link_landed",
  "audition_recommendation_impression", "audition_recommendation_clicked",
  "audition_recommendation_landed", "audition_recommendation_application_clicked", "email_signature_landed",
  "review_basic_action", "review_original_pdf_clicked", "review_document_preview_observed", "review_document_original_download_requested",
  "review_progress_v2", "review_save_attempted", "review_save_result", "pdf_processing_observed",
  "audition_post_viewed", "openchat_landed", "instagram_profile_landed", "another_post_viewed", "attachment_download_clicked",
  "home_banner_clicked",
  "show_viewed", "booking_started", "booking_succeeded", "booking_failed", "external_booking_clicked",
  "producer_post_published", "producer_show_published", "review_saved", "review_item_viewed",
  "review_active_time", "review_progress", "pdf_step_completed", "pdf_step_failed",
  "show_inventory_observed", "booking_inventory_observed",
  "community_list_viewed", "community_post_viewed", "community_openchat_landed", "community_compose_started", "community_post_created",
  "community_compose_abandoned", "community_comment_created", "community_like_toggled", "community_report_submitted",
] as const;
export type ProductEvent = typeof PRODUCT_EVENTS[number];

export const INTERNAL_BROWSER_KEY = "yesulin:analytics-internal:v1";
export const PRODUCT_SETTINGS_EVENT = "yesulin:product-settings";

export type AnalyticsContext = {
  readonly enabled: boolean;
  readonly internal: boolean;
  readonly actor: "anonymous" | "applicant" | "producer" | "admin";
  readonly identity?: string;
  readonly testObjects: readonly string[];
  /** key = 공개 공고 번호, value = 지원 양식 첨부의 0-based index */
  readonly formAttachments: Readonly<Record<string, readonly number[]>>;
};

export function environmentMatchesHost(environment: string | undefined, hostname: string) {
  if (environment === "production") return hostname === "yesulin.art" || hostname === "www.yesulin.art";
  if (environment === "development") return hostname === "dev.yesulin.art" || hostname === "localhost" || hostname === "127.0.0.1";
  return false;
}

const PROPERTY_KEYS = new Set<keyof ProductProperties>([
  "recommendation_section", "recommendation_placement", "recommendation_rank", "recommendation_view_id",
  "recommendation_click_id", "recommended_post_id", "post_status", "banner_id",
  "document_format", "preview_status", "pdf_open_source", "review_action", "input_method", "review_view",
  "metric_version", "pending_count", "held_count", "final_count", "save_kind", "processing_stage",
  "post_id", "show_id", "review_id", "item_id", "operation_id", "attachment_index", "attachment_kind",
  "has_application_form", "source", "reminder_campaign", "workflow", "step", "outcome", "error_code", "duration_ms", "active_ms",
  "extraction_status", "ticket_count", "eligible", "round", "total_count", "completed_count", "missing_field_count",
  "capacity", "reserved_tickets", "cancelled_count", "reservation_count", "session_id",
  "social_platform", "link_placement", "acquisition_channel", "attribution_version", "liked", "community_target",
]);

/** 실행 시에도 허용 키를 제한해 PDF 본문·URL·이름의 혼입을 방지한다. */
export function safeProductProperties(properties: ProductProperties): ProductProperties {
  return Object.fromEntries(Object.entries(properties).filter(([key, value]) => {
    if (!PROPERTY_KEYS.has(key as keyof ProductProperties)) return false;
    if (key === "document_format") return reviewDocumentFormat(value) !== undefined;
    if (key === "preview_status") return reviewPreviewStatus(value) !== undefined;
    if (key === "banner_id") return value === "audition-alert" || value === "producer-partnership";
    if (key === "social_platform") return SOCIAL_PLATFORMS.some(platform => platform === value);
    if (key === "link_placement") return LINK_PLACEMENTS.some(placement => placement === value);
    if (key === "acquisition_channel") return ACQUISITION_CHANNELS.includes(value as AcquisitionChannel);
    if (key === "reminder_campaign") return isReminderCampaign(value);
    if (key === "attribution_version") return value === 1;
    if (typeof value === "boolean") return true;
    if (typeof value === "number") return Number.isFinite(value) && value >= 0;
    if (typeof value !== "string" || value.length > 160) return false;
    return /^[a-zA-Z0-9_:.\-]+$/.test(value);
  }));
}

export function isTestObject(properties: ProductProperties, objects: readonly string[]) {
  if (properties.recommended_post_id && objects.includes(`post_id:${properties.recommended_post_id}`)) return true;
  return (["post_id", "show_id", "review_id"] as const).some(key =>
    properties[key] !== undefined && objects.includes(`${key}:${properties[key]}`));
}
