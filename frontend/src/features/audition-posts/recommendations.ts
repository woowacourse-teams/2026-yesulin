import type { AuditionRecommendationCard, PostRecommendations } from "./types";

export function parsePostRecommendations(value: unknown): PostRecommendations | null {
  if (!isRecord(value)) return null;
  const { popular, deadline, category } = value;
  if (!isCardList(popular) || !isCardList(deadline) || !isNullableText(category)) return null;
  return { popular, deadline, category, hasMoreDeadlinePosts: value.hasMoreDeadlinePosts === true };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNullableText(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isCardList(value: unknown): value is AuditionRecommendationCard[] {
  return Array.isArray(value) && value.every(isCard);
}

function isCard(value: unknown): value is AuditionRecommendationCard {
  if (!isRecord(value)) return false;
  const { id, category, title, deadline, deadlineText, thumbnailUrl } = value;
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0
    && typeof category === "string" && typeof title === "string" && typeof deadlineText === "string"
    && isNullableText(deadline) && isNullableText(thumbnailUrl);
}
