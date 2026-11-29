import type { ReviewEntry } from "./types";
import { acceptsDocument, LEGACY_EXTENSIONS } from "./upload-selection";

export function awaitingOriginal(entry: ReviewEntry) {
  return entry.processingStatus === "UPLOADING" && entry.previewStatus !== "READY" && entry.previewStatus !== "FAILED";
}

export function isPreviewReady(entry: ReviewEntry) {
  if (entry.previewStatus) return entry.previewStatus === "READY";
  if (awaitingOriginal(entry)) return false;
  return acceptsDocument(entry.originalFilename, LEGACY_EXTENSIONS);
}

export function countConversions(entries: readonly ReviewEntry[]) {
  const counts = { pending: 0, ready: 0, failed: 0 };
  for (const entry of entries) {
    if (awaitingOriginal(entry) || acceptsDocument(entry.originalFilename, LEGACY_EXTENSIONS)) continue;
    if (entry.previewStatus && entry.previewStatus !== "READY" && entry.previewStatus !== "FAILED") counts.pending++;
    if (entry.previewStatus === "READY") counts.ready++;
    if (entry.previewStatus === "FAILED") counts.failed++;
  }
  return counts;
}

export function appendReadyEntries(previous: readonly string[], entries: readonly ReviewEntry[]) {
  const eligible = new Set(entries.filter(isPreviewReady).map(entry => String(entry.id)));
  const order = previous.filter(id => eligible.delete(id));
  if (!eligible.size && order.length === previous.length) return previous;
  return [...order, ...eligible];
}
