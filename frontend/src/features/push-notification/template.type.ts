export type CatalogCopy = {
  /** GDD variant name when it is not a letter (e.g. "Won", "Refund"). */
  label?: string;
  title: string;
  body: string;
  cta: string;
  tone: string;
};

export type NotificationCatalogItem = {
  id: string;
  name: string;
  category: string;
  channel: string;
  priority: string;
  deepLink: string;
  variables: string[];
  references?: Partial<Record<string, CatalogCopy>>;
};

export type TemplateVersionBrief = {
  id: string;
  version: number;
  status: number;
  title: string;
  createdAt?: string;
};

export type NotificationTemplate = {
  id: string;
  ntId: string;
  ntName: string;
  category: string;
  channel: string;
  priority: string;
  variables: string[];
  variant: string;
  locale: "en" | "ar";
  version: number;
  title: string;
  body: string;
  cta: string;
  deepLink: string | null;
  imageUrl: string | null;
  tone: string | null;
  status: number;
  createdByName: string;
  createdAt?: string;
  updatedAt?: string;
  versions?: TemplateVersionBrief[];
};

export type ReadyTemplateLocale = {
  id: string;
  version: number;
  status: number;
  title: string;
  body: string;
  cta: string;
  deepLink: string | null;
  imageUrl: string | null;
  tone: string | null;
};

export type ReadyTemplate = {
  ntId: string;
  ntName: string;
  category: string;
  channel: string;
  priority: string;
  variant: string;
  english: ReadyTemplateLocale;
  arabic: ReadyTemplateLocale;
};

export type TemplateLocaleInput = {
  locale: "en" | "ar";
  title: string;
  body: string;
  cta: string;
  deepLink?: string;
  imageUrl?: string;
  tone?: string;
};

export const templateStatusLabel = (status: number) => {
  if (status === 1) return "In review";
  if (status === 2) return "Approved";
  if (status === 3) return "Archived";
  return "Draft";
};

export const localeLabel = (locale: string) =>
  locale === "ar" ? "Arabic" : "English";

const VARIABLE = /\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g;

export const unknownTemplateVariables = (text: string, allowed: string[]) => {
  const permitted = new Set(allowed);
  const unknown = new Set<string>();

  for (const match of text.matchAll(VARIABLE)) {
    if (!permitted.has(match[1])) unknown.add(match[1]);
  }

  return [...unknown];
};
