export const SOCIAL_PLATFORMS = ["tiktok", "instagram", "youtube"] as const;
export const LINK_PLACEMENTS = ["profile", "video", "comment", "story", "post", "unspecified"] as const;

export type SocialLink = {
  social_platform: typeof SOCIAL_PLATFORMS[number];
  link_placement: typeof LINK_PLACEMENTS[number];
};

export type HomeLanding =
  | { event: "instagram_profile_landed" | "email_signature_landed"; properties: Record<string, never> }
  | { event: "social_link_landed"; properties: SocialLink };

function isEmailSignature(query: URLSearchParams) {
  if (query.has("src")) return false;
  const tags = { utm_source: "gmail", utm_medium: "email", utm_campaign: "signature" };
  return Object.entries(tags).every(([key, value]) => query.getAll(key).length === 1 && query.get(key) === value);
}

function placement(query: URLSearchParams): SocialLink["link_placement"] {
  const value = query.get("pos") ?? query.get("utm_campaign");
  if (value === null && query.has("src")) return "profile";
  if (value === "channel_profile") return "profile";
  if (value === "video_description") return "video";
  if (value === "pinned_comment") return "comment";
  return LINK_PLACEMENTS.find(position => position === value) ?? "unspecified";
}

function socialLink(query: URLSearchParams): SocialLink | undefined {
  const sources = [...query.getAll("src"), ...query.getAll("utm_source")];
  if (sources.length !== 1) return;
  const platform = SOCIAL_PLATFORMS.find(name => name === sources[0]);
  if (!platform || query.getAll("pos").length + query.getAll("utm_campaign").length > 1) return;
  const media = query.getAll("utm_medium");
  if (media.length > 1 || (media.length === 1 && media[0] !== "social")) return;
  return { social_platform: platform, link_placement: placement(query) };
}

export function homeLanding({ pathname, search }: Location): HomeLanding | false {
  if (pathname !== "/") return false;
  const query = new URLSearchParams(search);
  if (isEmailSignature(query)) return { event: "email_signature_landed", properties: {} };
  const link = socialLink(query);
  if (!link) return false;
  if (query.get("src") === "instagram" && link.link_placement === "profile") {
    return { event: "instagram_profile_landed", properties: {} };
  }
  return { event: "social_link_landed", properties: link };
}
