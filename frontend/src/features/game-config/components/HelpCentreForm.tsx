import { useEffect, useState } from "react";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import {
  HELP_LINK_KINDS,
  type HelpCentreConfig,
  type HelpLinkKind,
  type HelpStoreUrls,
} from "../game-config.type";
import { HELP_LINK_LABEL, linkKindOf, urlBox, withLinkKind } from "../help-centre.logic";
import type { ConfigFormProps } from "./ConfigKeyEditor";

const TOPIC_LABEL: Record<string, string> = {
  account: "Account",
  purchases: "Purchases",
  gameplay: "Gameplay & Modes",
  progression: "Progression",
  bans_reports: "Bans & Reports",
  technical: "Technical",
};

/** One platform's address: empty = not set (the button or link is hidden there). */
const UrlField = ({
  label,
  value,
  onChange,
  disabled,
  onError,
}: {
  label: string;
  value: string | null;
  onChange: (next: string | null) => void;
  disabled: boolean;
  onError: (error: boolean) => void;
}) => {
  const [raw, setRaw] = useState(value ?? "");
  // A value that changes from outside (reload, another draft, JSON view) wins over the half-typed text.
  useEffect(() => setRaw(value ?? ""), [value]);
  const { error } = urlBox(raw);
  useEffect(() => {
    onError(!!error);
    return () => onError(false);
  }, [error, onError]);
  return (
    <TextField
      size="small"
      label={label}
      value={raw}
      disabled={disabled}
      error={!!error}
      placeholder="Not set: hidden on this platform"
      helperText={error ?? " "}
      sx={{ minWidth: 340, flex: 1 }}
      onChange={(event) => {
        setRaw(event.target.value);
        const box = urlBox(event.target.value);
        if (!box.error) onChange(box.value);
      }}
    />
  );
};

/**
 * Help Centre (`help_centre`, ADMIN only; SET-16, Customer Support Open Items 1, BF85).
 * Each article carries at most one link: "Contact the store" (Refunds from the store;
 * Apple or Google support by the platform the Captain runs) or "Manage subscriptions"
 * (Vault / VIP cancel; the store's subscription page). Texts and steps are edited in the
 * JSON view. A box left empty hides that link on that platform.
 */
const HelpCentreForm = ({ value, onChange, disabled, onBlocked }: ConfigFormProps<HelpCentreConfig>) => {
  const [bad, setBad] = useState<Record<string, boolean>>({});
  useEffect(() => {
    onBlocked?.(Object.values(bad).some(Boolean));
  }, [bad, onBlocked]);
  const flag = (id: string) => (error: boolean) =>
    setBad((prev) => (prev[id] === error ? prev : { ...prev, [id]: error }));

  const setUrls = (key: "store_support_urls" | "store_subscription_urls", next: HelpStoreUrls) =>
    onChange({ ...value, [key]: next });

  const setKind = (topicIndex: number, articleIndex: number, kind: HelpLinkKind) =>
    onChange({
      ...value,
      topics: value.topics.map((t, ti) =>
        ti !== topicIndex
          ? t
          : { ...t, articles: t.articles.map((a, ai) => (ai === articleIndex ? withLinkKind(a, kind) : a)) },
      ),
    });

  const urlBlock = (
    key: "store_support_urls" | "store_subscription_urls",
    title: string,
    note: string,
  ) => {
    const urls = value[key] ?? { google_play: null, app_store: null };
    return (
      <section className="flex flex-col gap-1">
        <p className="font-semibold">{title}</p>
        <p className="text-sm text-slate-600">{note}</p>
        <div className="flex flex-wrap gap-3 pt-2">
          <UrlField
            label="Google Play"
            value={urls.google_play}
            disabled={disabled}
            onError={flag(`${key}.google_play`)}
            onChange={(next) => setUrls(key, { ...urls, google_play: next })}
          />
          <UrlField
            label="App Store"
            value={urls.app_store}
            disabled={disabled}
            onError={flag(`${key}.app_store`)}
            onChange={(next) => setUrls(key, { ...urls, app_store: next })}
          />
        </div>
      </section>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-slate-600">
        An article shows no link, <b>Contact the store</b> or <b>Manage subscriptions</b>, never both. The game opens
        the Apple page on iPhone and the Google Play page on Android. Article texts and steps are edited in the JSON
        view.
      </p>

      {urlBlock(
        "store_support_urls",
        "Contact the store: support pages",
        "Opened by the Contact the store button (Refunds from the store, and any article set to Contact the store).",
      )}
      {urlBlock(
        "store_subscription_urls",
        "Manage subscriptions: subscription pages",
        "Opened by the Manage subscriptions link (Vault / VIP cancel).",
      )}

      <section className="flex flex-col gap-2">
        <p className="font-semibold">Link on each article</p>
        {value.topics.map((topic, ti) => (
          <div key={topic.category} className="flex flex-col gap-1">
            <p className="text-sm text-slate-500">{TOPIC_LABEL[topic.category] ?? topic.category}</p>
            {topic.articles.map((article, ai) => (
              <div key={article.id} className="flex flex-wrap items-center gap-3">
                <span className="flex-1 min-w-[16rem] text-sm">
                  {article.title.en} <span className="font-mono text-xs text-slate-400">{article.id}</span>
                </span>
                <TextField
                  select
                  size="small"
                  label="Link"
                  value={linkKindOf(article)}
                  disabled={disabled}
                  sx={{ width: 220 }}
                  onChange={(event) => setKind(ti, ai, event.target.value as HelpLinkKind)}
                >
                  {HELP_LINK_KINDS.map((kind) => (
                    <MenuItem key={kind} value={kind}>
                      {HELP_LINK_LABEL[kind]}
                    </MenuItem>
                  ))}
                </TextField>
              </div>
            ))}
          </div>
        ))}
      </section>
    </div>
  );
};

export default HelpCentreForm;
