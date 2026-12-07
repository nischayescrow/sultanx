import { ar } from "./ar";
import { en, type Copy } from "./en";

export type Lang = "ar" | "en";
export const LANGS: Lang[] = ["ar", "en"];
export const DEFAULT_LANG: Lang = "ar";

const COPY: Record<Lang, Copy> = { ar, en };

export function getCopy(lang: Lang): Copy {
  return COPY[lang];
}

export function otherLang(lang: Lang): Lang {
  return lang === "ar" ? "en" : "ar";
}

/** Path of a page in a language. Arabic is the default and has no prefix. */
export function pathFor(lang: Lang, page = ""): string {
  const clean = page.replace(/^\/+|\/+$/g, "");
  if (lang === "ar") return clean ? `/${clean}/` : "/";
  return clean ? `/en/${clean}/` : "/en/";
}

export type { Copy };
