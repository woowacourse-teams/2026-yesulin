// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { trackReservationEvent } from "@/features/analytics/events";
import { trackProductEvent } from "@/features/analytics/product-analytics";
import { createReservation } from "@/features/shows/api";
import type { PublicShow, PublicShowSession } from "@/features/shows/types";
import { ReservationSheet } from "./reservation-sheet";

vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));
vi.mock("@/features/shows/api", () => ({ createReservation: vi.fn() }));
vi.mock("@/features/analytics/events", () => ({ trackReservationEvent: vi.fn() }));
vi.mock("@/features/analytics/product-analytics", () => ({ trackProductEvent: vi.fn() }));

const session = { id: 1, startsAt: "2030-12-01T10:00:00Z", remainingSeats: 1, maxTicketCount: 1, bookable: true };
const show = { id: "show-1", title: "햄릿", inquiryPhone: "010-1234-5678", maxTicketsPerReservation: 10 } as PublicShow;
const receipt = { code: "ABCD2345", showTitle: "햄릿", startsAt: session.startsAt, ticketCount: 1, bookerName: "홍길동" };

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const onReserved = vi.fn();

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", () => 0);
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  vi.clearAllMocks();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it("응답을 잃고 매진된 뒤에도 최초 요청으로 예매번호를 복구하고 성공을 한 번만 기록한다", async () => {
  vi.mocked(createReservation).mockRejectedValueOnce(new TypeError("connection closed")).mockResolvedValueOnce(receipt);
  renderSheet(session);
  act(() => {
    fill("bookerName", "홍길동");
    fill("bookerPhone", "010-1234-5678");
    input("privacyAgreed").click();
  });
  await act(async () => submitButton().click());
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("예매 결과를 받지 못했어요");
  expect(trackProductEvent).not.toHaveBeenCalledWith("booking_succeeded", expect.anything());

  renderSheet({ ...session, remainingSeats: 0, maxTicketCount: 0, bookable: false });
  expect(submitButton().disabled).toBe(false);
  expect(submitButton().textContent).toBe("예매 결과 다시 확인");
  await act(async () => submitButton().click());

  const [first, retry] = vi.mocked(createReservation).mock.calls;
  expect(first?.[2].requestId).toEqual(expect.any(String));
  expect(retry).toEqual(first);
  expect(onReserved).toHaveBeenCalledExactlyOnceWith(receipt);
  expect(trackReservationEvent).toHaveBeenCalledWith("reservation_submit_success", { ticket_count: 1 });
  expect(vi.mocked(trackProductEvent).mock.calls.filter(([event]) => event === "booking_succeeded")).toEqual([
    ["booking_succeeded", { show_id: show.id, ticket_count: 1 }],
  ]);
});

function renderSheet(currentSession: PublicShowSession) {
  act(() => root.render(
    <ReservationSheet open show={show} session={currentSession}
      onClose={vi.fn()} onReserved={onReserved} onStale={vi.fn()} />,
  ));
}

function submitButton() {
  return document.querySelector<HTMLButtonElement>('button[type="submit"]')!;
}

function input(name: string) {
  return document.querySelector<HTMLInputElement>(`#show-reservation-${name}`)!;
}

function fill(name: string, value: string) {
  const field = input(name);
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}
