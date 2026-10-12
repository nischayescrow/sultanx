import { useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import type { RootState } from "../../../store/store";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import toast from "react-hot-toast";
import { searchUsers } from "../../user/services/user.service";
import type { UserDoc } from "../../user/user.type";
import {
  addTestPhone,
  fetchTestPhones,
  removeTestPhone,
  sendTest,
} from "../services/push-notification.service";
import { fetchReadyTemplates } from "../services/template.service";
import type { ReadyTemplate } from "../template.type";
import { apiError, playerLabel } from "../push-notification.type";
import { canPush } from "../push-access";

const VARIABLE = /\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g;
const BANNED = /last chance|hurry|now or never/i;
const EXPIRING = new Set([
  "NT-008",
  "NT-009",
  "NT-011",
  "NT-015",
  "NT-017",
  "NT-018",
  "NT-028",
]);

type Phone = {
  id: string;
  userId: string;
  label: string;
  playerId: string;
  name: string;
  hasToken: boolean;
  active: boolean;
};

const applyVars = (text: string, values: Record<string, string>) =>
  text.replace(VARIABLE, (match, name: string) =>
    values[name]?.trim() ? values[name].trim() : match,
  );

const namesIn = (...parts: (string | null | undefined)[]) => {
  const used = new Set<string>();
  for (const match of parts.filter(Boolean).join("\n").matchAll(VARIABLE)) {
    used.add(match[1]);
  }
  return [...used];
};

const firebasePayload = (
  title: string,
  body: string,
  imageUrl: string | null,
  deepLink: string | null,
) => ({
  notification: {
    title,
    body,
    ...(imageUrl ? { imageUrl } : {}),
  },
  data: {
    campaignId: "(assigned when the test is queued)",
    ...(deepLink ? { deepLink } : {}),
  },
  android: {
    priority: "high",
    notification: {
      sound: "default",
      channelId: "high_importance_channel",
      ...(imageUrl ? { imageUrl } : {}),
    },
  },
  apns: {
    headers: { "apns-collapse-id": "(campaign id)" },
    payload: {
      aps: {
        sound: "default",
        ...(imageUrl ? { mutableContent: true } : {}),
      },
    },
    ...(imageUrl ? { fcmOptions: { imageUrl } } : {}),
  },
});

const TestSend = () => {
  const role = useSelector((state: RootState) => state.user.data?.role);
  const canTest = canPush(role, "test");
  const [ready, setReady] = useState<ReadyTemplate[]>([]);
  const [phones, setPhones] = useState<Phone[]>([]);
  const [quota, setQuota] = useState({ used: 0, limit: 20 });
  const [ntId, setNtId] = useState("");
  const [variant, setVariant] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [phoneId, setPhoneId] = useState("");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<UserDoc[]>([]);
  const [label, setLabel] = useState("");
  const [picked, setPicked] = useState<UserDoc | null>(null);
  const [busy, setBusy] = useState(false);

  const loadPhones = async () => {
    const res = await fetchTestPhones();
    setPhones(res.data.data ?? []);
    setQuota(res.data.quota ?? { used: 0, limit: 20 });
  };

  useEffect(() => {
    fetchReadyTemplates()
      .then((res) => {
        const data = (res.data.data ?? []) as ReadyTemplate[];
        setReady(data);
        if (data[0]) {
          setNtId(data[0].ntId);
          setVariant(data[0].variant);
        }
      })
      .catch(() => setReady([]));
    loadPhones().catch((error) => {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    });
  }, []);

  const types = [...new Map(ready.map((item) => [item.ntId, item])).values()];
  const variants = ready.filter((item) => item.ntId === ntId);
  const selected = ready.find((item) => item.ntId === ntId && item.variant === variant);

  const names = selected
    ? namesIn(
        selected.english.title,
        selected.english.body,
        selected.english.cta,
        selected.arabic.title,
        selected.arabic.body,
        selected.arabic.cta,
      )
    : [];

  const rendered = useMemo(() => {
    if (!selected) return null;
    const fill = (text: string | null) => applyVars(text ?? "", values);
    return {
      titleEn: fill(selected.english.title),
      bodyEn: fill(selected.english.body),
      ctaEn: fill(selected.english.cta),
      titleAr: fill(selected.arabic.title),
      bodyAr: fill(selected.arabic.body),
      ctaAr: fill(selected.arabic.cta),
      imageUrl: selected.english.imageUrl || selected.arabic.imageUrl,
      deepLink: selected.english.deepLink || selected.arabic.deepLink,
    };
  }, [selected, values]);

  const issues = useMemo(() => {
    if (!rendered || !selected) return [];
    const found: string[] = [];
    if (!rendered.titleEn.trim() || !rendered.bodyEn.trim()) {
      found.push("English title and body are required");
    }
    if (!rendered.titleAr.trim() || !rendered.bodyAr.trim()) {
      found.push("Arabic title and body are required");
    }
    for (const name of namesIn(
      rendered.titleEn,
      rendered.bodyEn,
      rendered.ctaEn,
      rendered.titleAr,
      rendered.bodyAr,
      rendered.ctaAr,
    )) {
      found.push(`Fill {${name}} before sending a test`);
    }
    const copy = `${rendered.titleEn}\n${rendered.bodyEn}\n${rendered.ctaEn}\n${rendered.titleAr}\n${rendered.bodyAr}\n${rendered.ctaAr}`;
    if (!EXPIRING.has(selected.ntId) && BANNED.test(copy)) {
      found.push(
        "Remove “last chance”, “hurry”, and “now or never” unless this notification is an expiry",
      );
    }
    return found;
  }, [rendered, selected]);

  const onSearch = (value: string) => {
    setQuery(value);
    setPicked(null);
    if (value.trim().length < 2) {
      setHits([]);
      return;
    }
    searchUsers(value.trim(), 8, 0)
      .then((res) => setHits(res.data.data ?? []))
      .catch(() => setHits([]));
  };

  const onAdd = async () => {
    if (!picked || !label.trim()) return;
    setBusy(true);
    try {
      const res = await addTestPhone({ userId: picked.id, label: label.trim() });
      toast.success(res.data.message);
      setPicked(null);
      setQuery("");
      setLabel("");
      setHits([]);
      await loadPhones();
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  const onRemove = async (id: string) => {
    setBusy(true);
    try {
      const res = await removeTestPhone(id);
      toast.success(res.data.message);
      if (phoneId === id) setPhoneId("");
      await loadPhones();
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  const onSend = async () => {
    if (!selected || !phoneId || issues.length) return;
    const phone = phones.find((item) => item.id === phoneId);
    if (!phone) return;
    setBusy(true);
    try {
      const res = await sendTest({
        ntId: selected.ntId,
        variant: selected.variant,
        userId: phone.userId,
        idempotencyKey: crypto.randomUUID(),
        variables: names
          .map((key) => ({ key, value: (values[key] ?? "").trim() }))
          .filter((entry) => entry.value),
      });
      toast.success(res.data.message);
      await loadPhones();
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <p className="font-semibold">Team phones</p>
        <p className="text-sm text-slate-600">
          Tests go only to this list. {quota.used} of {quota.limit} tests used
          in the last hour.
        </p>
        <div className="flex flex-wrap gap-3">
          <TextField
            label="Find a player"
            value={query}
            onChange={(event) => onSearch(event.target.value)}
            sx={{ minWidth: 240 }}
          />
          <TextField
            label="Phone label"
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            slotProps={{ htmlInput: { maxLength: 64 } }}
          />
          <Button
            variant="outlined"
            disabled={busy || !picked || !label.trim()}
            onClick={() => void onAdd()}
          >
            Add
          </Button>
        </div>
        {hits.length > 0 && (
          <div className="border border-slate-200 rounded-md max-w-xl">
            {hits.map((user) => (
              <button
                key={user.id}
                type="button"
                className="w-full text-left px-3 py-2 hover:bg-slate-50 text-sm"
                onClick={() => {
                  setPicked(user);
                  setQuery(`${playerLabel(user)} · ${user.playerId}`);
                  setHits([]);
                }}
              >
                {playerLabel(user)} · {user.playerId}
              </button>
            ))}
          </div>
        )}
        <div className="flex flex-col gap-2">
          {phones.map((phone) => (
            <div
              key={phone.id}
              className="flex flex-wrap items-center gap-3 border border-slate-200 rounded-md px-3 py-2"
            >
              <span className="font-semibold">{phone.label}</span>
              <span className="text-sm text-slate-600">
                {phone.name} · {phone.playerId}
                {!phone.hasToken ? " · No device" : ""}
                {!phone.active ? " · Inactive" : ""}
              </span>
              <Button
                size="small"
                color="warning"
                disabled={busy}
                onClick={() => void onRemove(phone.id)}
              >
                Remove
              </Button>
            </div>
          ))}
          {phones.length === 0 && (
            <p className="text-sm text-slate-600">No team phones yet.</p>
          )}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <p className="font-semibold">Preview and send</p>
        <div className="flex flex-wrap gap-3">
          <TextField
            select
            label="Notification type"
            value={ntId}
            onChange={(event) => {
              const next = event.target.value;
              const nextVariants = ready.filter((item) => item.ntId === next);
              setNtId(next);
              setVariant(nextVariants[0]?.variant ?? "");
              setValues({});
            }}
            sx={{ minWidth: 280 }}
          >
            {types.map((item) => (
              <MenuItem key={item.ntId} value={item.ntId}>
                {item.ntId} · {item.ntName}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="Variant"
            value={variant}
            onChange={(event) => {
              setVariant(event.target.value);
              setValues({});
            }}
            sx={{ width: 120 }}
          >
            {variants.map((item) => (
              <MenuItem key={item.variant} value={item.variant}>
                {item.variant}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="Team phone"
            value={phoneId}
            onChange={(event) => setPhoneId(event.target.value)}
            sx={{ minWidth: 240 }}
          >
            <MenuItem value="">Select a phone</MenuItem>
            {phones.map((phone) => (
              <MenuItem key={phone.id} value={phone.id}>
                {phone.label} · {phone.playerId}
              </MenuItem>
            ))}
          </TextField>
        </div>

        {names.map((name) => (
          <TextField
            key={name}
            label={`{${name}}`}
            value={values[name] ?? ""}
            onChange={(event) =>
              setValues((current) => ({ ...current, [name]: event.target.value }))
            }
            slotProps={{ htmlInput: { maxLength: 80 } }}
          />
        ))}

        {rendered && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-md border border-slate-200 px-4 py-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  English
                </p>
                <p className="mt-2 font-semibold">{rendered.titleEn}</p>
                <p className="mt-1 text-sm whitespace-pre-wrap">{rendered.bodyEn}</p>
                {rendered.ctaEn && (
                  <p className="mt-2 text-sm font-semibold">{rendered.ctaEn}</p>
                )}
              </div>
              <div className="rounded-md border border-slate-200 px-4 py-3" dir="rtl">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Arabic
                </p>
                <p className="mt-2 font-semibold">{rendered.titleAr}</p>
                <p className="mt-1 text-sm whitespace-pre-wrap">{rendered.bodyAr}</p>
                {rendered.ctaAr && (
                  <p className="mt-2 text-sm font-semibold">{rendered.ctaAr}</p>
                )}
              </div>
            </div>
            <pre className="text-xs bg-slate-50 border border-slate-200 rounded-md p-3 overflow-x-auto">
              {JSON.stringify(
                {
                  english: firebasePayload(
                    rendered.titleEn,
                    rendered.bodyEn,
                    rendered.imageUrl,
                    rendered.deepLink,
                  ),
                  arabic: firebasePayload(
                    rendered.titleAr,
                    rendered.bodyAr,
                    rendered.imageUrl,
                    rendered.deepLink,
                  ),
                },
                null,
                2,
              )}
            </pre>
          </>
        )}

        {issues.length > 0 && (
          <ul className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 list-disc pl-8">
            {issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        )}

        <Button
          variant="contained"
          className="self-start"
          disabled={busy || !selected || !phoneId || issues.length > 0 || quota.used >= quota.limit || !canTest}
          onClick={() => void onSend()}
        >
          {busy ? <CircularProgress size={18} color="inherit" /> : "Send test"}
        </Button>
      </section>
    </div>
  );
};

export default TestSend;
