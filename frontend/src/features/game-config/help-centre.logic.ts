import type { HelpArticle, HelpLinkKind } from "./game-config.type.ts";

/** What the admin sees for each link type (Customer Support Open Items 1). */
export const HELP_LINK_LABEL: Record<HelpLinkKind, string> = {
  none: "No link",
  store_support: "Contact the store",
  manage_subscriptions: "Manage subscriptions",
};

/** The link type of an article; a value saved before BF85 has only `store_links` (true = Contact the store). */
export const linkKindOf = (a: Pick<HelpArticle, "link_kind" | "store_links">): HelpLinkKind =>
  a.link_kind ?? (a.store_links ? "store_support" : "none");

/** The article with a new link type; `store_links` follows it (true only for Contact the store), as DriftGame keeps it. */
export const withLinkKind = (a: HelpArticle, kind: HelpLinkKind): HelpArticle => ({
  ...a,
  link_kind: kind,
  store_links: kind === "store_support",
});

/** One URL box: empty = not set (null, the button or link is hidden); otherwise an https:// address of at most 300 characters. */
export const urlBox = (raw: string): { value: string | null; error: string | null } => {
  const text = raw.trim();
  if (!text) return { value: null, error: null };
  if (text.length > 300) return { value: text, error: "At most 300 characters" };
  try {
    const url = new URL(text);
    if (url.protocol !== "https:") return { value: text, error: "Use an https:// address" };
  } catch {
    return { value: text, error: "Not a valid address" };
  }
  return { value: text, error: null };
};
