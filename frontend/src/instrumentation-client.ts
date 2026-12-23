import * as Sentry from "@sentry/nextjs";
import { sentryCommonOptions } from "./features/monitoring/sentry-config";

Sentry.init({
  ...sentryCommonOptions(),
  tracePropagationTargets: [/^\/api(?:\/|$)/, /^\/oauth2(?:\/|$)/, /^\/login\/oauth2(?:\/|$)/],
  integrations: [Sentry.browserTracingIntegration({
    shouldCreateSpanForRequest: (url) => !containsStorageUrl(url),
  })],
  beforeSend(event) {
    sanitizeRequest(event);
    if (containsStorageUrl(event.message)) event.message = "[Filtered]";
    for (const exception of event.exception?.values ?? []) {
      if (containsStorageUrl(exception.value)) exception.value = "[Filtered]";
    }
    return event;
  },
  beforeSendTransaction(event) {
    sanitizeRequest(event);
    event.spans = event.spans?.filter((span) => {
      if (containsStorageUrl(span.description)) return false;
      if (!span.data) return true;
      if (Object.values(span.data).some(containsStorageUrl)) return false;
      stripQueries(span.data, ["url", "http.url", "url.full"]);
      delete span.data["http.query"];
      delete span.data["url.query"];
      return true;
    });
    return event;
  },
  beforeBreadcrumb(breadcrumb) {
    if (breadcrumb.category === "console" || breadcrumb.category === "ui.click") return null;
    if (containsStorageUrl(breadcrumb.message)) return null;
    if (breadcrumb.data) {
      if (Object.values(breadcrumb.data).some(containsStorageUrl)) return null;
      stripQueries(breadcrumb.data, ["from", "to", "url"]);
    }
    return breadcrumb;
  },
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;

function containsStorageUrl(value: unknown) {
  return typeof value === "string" && /\/private\/|X-Amz-(?:Signature|Credential)=/i.test(value);
}

function sanitizeRequest(event: Sentry.Event) {
  if (!event.request) return;
  delete event.request.query_string;
  if (containsStorageUrl(event.request.url)) delete event.request.url;
  if (event.request.url) event.request.url = event.request.url.split("?", 1)[0];
}

function stripQueries(data: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = data[key];
    if (typeof value === "string") data[key] = value.split("?", 1)[0];
  }
}
