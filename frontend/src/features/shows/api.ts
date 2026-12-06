import { request } from "@/features/auditions/api-client";
import { trackProductEvent } from "@/features/analytics/product-analytics";
import type { CreateReservation, PublicShow, PublicShowSummary, ReservationReceipt } from "./types";

const PUBLIC_SHOWS_PATH = "/v1/public/shows";
const RESERVATION_RESPONSE_TIMEOUT_MS = 15_000;

export async function getPublicShows(): Promise<readonly PublicShowSummary[]> {
  const response = await request<{ readonly shows: readonly PublicShowSummary[] }>(PUBLIC_SHOWS_PATH);
  return response.shows;
}

export function getPublicShow(showId: string): Promise<PublicShow> {
  return request<PublicShow>(`${PUBLIC_SHOWS_PATH}/${encodeURIComponent(showId)}`);
}

/** 외부 링크 공연에서 예매하기를 누르면 예술in을 거쳐 예매하러 간 기록을 남긴다. 관객 이동은 기다리지 않는다. */
export function recordExternalReservationVisit(showId: string): Promise<void> {
  void trackProductEvent("external_booking_clicked", { show_id: showId });
  return request<void>(`${PUBLIC_SHOWS_PATH}/${encodeURIComponent(showId)}/external-reservation-visits`, { method: "POST" });
}

/** 비회원 예매. 휴대폰은 010-1234-5678 형식으로 보낸다. */
export function createReservation(
  showId: string,
  sessionId: number,
  input: CreateReservation,
): Promise<ReservationReceipt> {
  return request<ReservationReceipt>(
    `${PUBLIC_SHOWS_PATH}/${encodeURIComponent(showId)}/sessions/${sessionId}/reservations`,
    {
      method: "POST",
      signal: AbortSignal.timeout(RESERVATION_RESPONSE_TIMEOUT_MS),
      body: JSON.stringify({
        requestId: input.requestId,
        bookerName: input.bookerName.trim(),
        bookerPhone: input.bookerPhone.trim(),
        ticketCount: input.ticketCount,
        privacyAgreed: input.privacyAgreed,
      }),
    },
  );
}
