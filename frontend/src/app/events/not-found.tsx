"use client";

import { usePathname } from "next/navigation";
import { MissingEvent } from "@/components/events/event-detail";
import { EventScreen } from "@/components/events/event-screen";

export default function EventNotFound() {
  const eventId = /^\/events\/([1-9]\d{0,17})(?:\/register)?\/?$/.exec(usePathname())?.[1];
  return <EventScreen backToList><MissingEvent eventId={eventId} /></EventScreen>;
}
