import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import ArabicField from "../../features/game-config/components/ArabicField";
import { canPush } from "../../features/push-notification/push-access";
import { formatPushDate } from "../../features/push-notification/push-notification.type";
import {
  Badge,
  ConfirmDialog,
  LoadState,
  NotifPage,
  PageHeader,
  Panel,
  PhonePreview,
  Table,
} from "../../features/notif/components/NotifUi";
import { attempt, useLoad, useRole, useUserId } from "../../features/notif/notifHooks";
import {
  approveTemplate,
  archiveTemplate,
  createTemplate,
  fetchCatalog,
  fetchMediaStatus,
  fetchTemplates,
  submitTemplate,
  uploadImage,
} from "../../features/notif/services/notif.service";
import { gameError, type NotifTemplate, type TemplateStatus } from "../../features/notif/notif.type";

type Copy = { title: string; body: string; cta: string };
const BLANK: Copy = { title: "", body: "", cta: "" };
const COPY = {
  tone: "Tone tag",
  image: "Media · push image",
  imageHint: "PNG or JPEG, up to 700 KB.",
  imageOff: "Image upload is not connected yet (the image bucket is not set up).",
  history: "Version history",
};
const MAX_IMAGE = 716_800;
const IMAGE_ERRORS: Record<string, string> = {
  IMAGE_STORE_NOT_CONFIGURED: "Image upload is not connected yet (the image bucket is not set up).",
  IMAGE_TYPE_NOT_ALLOWED: "Only PNG or JPEG images are allowed.",
  IMAGE_EMPTY: "The image file is empty.",
  IMAGE_TOO_LARGE: "The image is over 700 KB.",
  IMAGE_TYPE_MISMATCH: "The file content does not match its PNG/JPEG type.",
};
const imageCode = (e: unknown) => {
  const d = (e as { response?: { data?: { code?: string; message?: unknown } } })?.response?.data;
  return d?.code ?? (typeof d?.message === "string" ? d.message : undefined);
};
const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
const TONE: Record<TemplateStatus, "ok" | "acc" | "info" | "dim"> = { approved: "ok", review: "info", draft: "acc", archived: "dim" };

/**
 * ADM-23a Template library: English with validated variables; Arabic optional ("Convert from English",
 * players see English until it is filled). Versions go draft → review → approved (LEAD, password).
 */
const NotifTemplates = () => {
  const role = useRole();
  const canEdit = canPush(role, "writeTemplate");
  const canApprove = canPush(role, "approve");
  const me = useUserId();
  const catalog = useLoad(fetchCatalog);
  const all = useLoad(() => fetchTemplates());
  const media = useLoad(fetchMediaStatus);
  const [uploading, setUploading] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [storeOff, setStoreOff] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const uploadOff = storeOff || media.data?.configured === false;
  const [nt, setNt] = useState("");
  const [variant, setVariant] = useState("A");
  const [loc, setLoc] = useState<"en" | "ar">("en");
  const [en, setEn] = useState<Copy>(BLANK);
  const [ar, setAr] = useState<Copy>(BLANK);
  const [tone, setTone] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [archiving, setArchiving] = useState<NotifTemplate | null>(null);

  const templates = all.data ?? [];
  const item = catalog.data?.find((i) => i.id === nt) ?? null;

  const rows = rowsOf(templates);
  const current = rows.find((r) => r.nt === nt && r.variant === variant);
  const shown = current?.[loc];

  /** Opens an NT · variant: its newest saved copy, else the GDD copy. */
  const select = (nextNt: string, nextVariant: string) => {
    setNt(nextNt);
    setVariant(nextVariant);
    const row = rows.find((r) => r.nt === nextNt && r.variant === nextVariant);
    const gdd = catalog.data?.find((i) => i.id === nextNt)?.variants.find((v) => v.variant === nextVariant);
    const pick = (t?: NotifTemplate): Copy | null => (t ? { title: t.title, body: t.body, cta: t.cta } : null);
    setEn(pick(row?.en) ?? (gdd ? { title: gdd.title, body: gdd.body, cta: gdd.cta } : BLANK));
    setAr(pick(row?.ar) ?? BLANK);
    const meta = row?.en ?? row?.ar;
    setTone(meta?.tone ?? "");
    setImageUrl(meta?.image_url ?? "");
  };

  const copy = loc === "en" ? en : ar;
  const setCopy = (patch: Partial<Copy>) => (loc === "en" ? setEn({ ...en, ...patch }) : setAr({ ...ar, ...patch }));

  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    const ok = await attempt(work, done);
    setBusy(false);
    if (ok) void all.reload();
    return ok;
  };

  const pickImage = async (file: File | undefined) => {
    if (fileRef.current) fileRef.current.value = "";
    if (!file) return;
    setImageError(null);
    const max = media.data?.max_bytes ?? MAX_IMAGE;
    if (file.type !== "image/png" && file.type !== "image/jpeg") return setImageError(IMAGE_ERRORS.IMAGE_TYPE_NOT_ALLOWED);
    if (file.size === 0) return setImageError(IMAGE_ERRORS.IMAGE_EMPTY);
    if (file.size > max) return setImageError(IMAGE_ERRORS.IMAGE_TOO_LARGE);
    setUploading(true);
    try {
      const res = await uploadImage({ content_type: file.type, data_base64: await toBase64(file) });
      setImageUrl(res.data.data.url);
    } catch (e) {
      const code = imageCode(e);
      if (code === "IMAGE_STORE_NOT_CONFIGURED") setStoreOff(true);
      setImageError((code && IMAGE_ERRORS[code]) || gameError(e));
    }
    setUploading(false);
  };

  const newVersion = () =>
    run(() => createTemplate({ nt, variant, locale: loc, title: copy.title.trim(), body: copy.body.trim(), cta: copy.cta.trim(), tone: tone.trim() || null, image_url: imageUrl.trim() || null }), "New draft version saved");

  const gddVariants = item?.variants.map((v) => v.variant) ?? [];
  const variantChoices = [...new Set([...gddVariants, ...rows.filter((r) => r.nt === nt).map((r) => r.variant), "A"])].sort();

  return (
    <NotifPage>
      <PageHeader
        crumb="Notifications · Template library"
        title="Templates"
        sub="English with validated variables. Arabic is optional for now: Convert from English, and players see English until it is filled."
        actions={
          <>
            <Button component={Link} to={`/push-notifications/test${nt ? `?nt=${nt}&variant=${variant}` : ""}`} variant="outlined">Test send</Button>
            <Button variant="contained" disabled={!canEdit || busy || !nt || !copy.title.trim() || !copy.body.trim() || !copy.cta.trim()}
              onClick={() => void newVersion()}>New version</Button>
          </>
        }
      />
      <LoadState of={all} what="templates" />
      <LoadState of={catalog} what="the NT catalog" />
      <Table head={["NT", "Template", "Locales", "Version", "Status"]}>
        {rows.map((r) => {
          const t = r.en ?? r.ar!;
          const sel = r.nt === nt && r.variant === variant;
          return (
            <tr key={`${r.nt}-${r.variant}`} className={`cursor-pointer ${sel ? "bg-amber-50" : ""}`}
              onClick={() => select(r.nt, r.variant)}>
              <td className="font-bold whitespace-nowrap">{r.nt} · {r.variant}</td>
              <td>{t.title}</td>
              <td>{[r.en && "EN", r.ar && "AR"].filter(Boolean).join(" · ")}</td>
              <td>{[r.en && `EN v${r.en.version}`, r.ar && `AR v${r.ar.version}`].filter(Boolean).join(" · ")}</td>
              <td><Badge tone={TONE[t.status]}>{t.status}</Badge></td>
            </tr>
          );
        })}
        {rows.length === 0 && (
          <tr><td colSpan={5} className="text-slate-500">No templates yet. Pick a notification type below and save a version.</td></tr>
        )}
      </Table>
      <div className="flex flex-wrap items-start gap-5">
        <div className="flex-[2_1_560px] min-w-0 flex flex-col gap-4">
          <Panel
            label={nt ? `${nt} · variant ${variant}` : "New template"}
            right={
              <ToggleButtonGroup size="small" exclusive value={loc} onChange={(_, v) => v && setLoc(v)}>
                <ToggleButton value="en">English</ToggleButton>
                <ToggleButton value="ar">Arabic</ToggleButton>
              </ToggleButtonGroup>
            }
          >
            <div className="flex flex-wrap gap-3">
              <TextField select size="small" label="Notification type" sx={{ minWidth: 320 }} value={nt}
                onChange={(e) => select(e.target.value, "A")}>
                {(catalog.data ?? []).filter((i) => i.push || i.inbox).map((i) => (
                  <MenuItem key={i.id} value={i.id}>{i.id} · {i.name}</MenuItem>
                ))}
              </TextField>
              <TextField select size="small" label="Variant" sx={{ width: 120 }} value={variant} disabled={!nt}
                onChange={(e) => select(nt, e.target.value)}>
                {variantChoices.map((v) => <MenuItem key={v} value={v}>{v}</MenuItem>)}
              </TextField>
            </div>
            {loc === "en" ? (
              <>
                <TextField size="small" label="Title" value={en.title} disabled={!canEdit} onChange={(e) => setCopy({ title: e.target.value })}
                  slotProps={{ htmlInput: { maxLength: 120 } }} />
                <TextField size="small" label="Body" multiline minRows={2} value={en.body} disabled={!canEdit}
                  onChange={(e) => setCopy({ body: e.target.value })} slotProps={{ htmlInput: { maxLength: 500 } }} />
                <TextField size="small" label="Button" value={en.cta} disabled={!canEdit} onChange={(e) => setCopy({ cta: e.target.value })}
                  slotProps={{ htmlInput: { maxLength: 40 } }} />
              </>
            ) : (
              <>
                <ArabicField label="Title" value={ar.title || null} english={en.title} disabled={!canEdit} maxLength={120}
                  onChange={(v) => setAr({ ...ar, title: v ?? "" })} />
                <ArabicField label="Body" value={ar.body || null} english={en.body} disabled={!canEdit} maxLength={500} multiline
                  onChange={(v) => setAr({ ...ar, body: v ?? "" })} />
                <ArabicField label="Button" value={ar.cta || null} english={en.cta} disabled={!canEdit} maxLength={40}
                  onChange={(v) => setAr({ ...ar, cta: v ?? "" })} />
              </>
            )}
            <div className="flex flex-wrap gap-3">
              <TextField size="small" label={COPY.tone} sx={{ flex: "1 1 200px" }} value={tone} disabled={!canEdit}
                onChange={(e) => setTone(e.target.value)} slotProps={{ htmlInput: { maxLength: 80 } }} />
              <div className="flex flex-[2_1_320px] flex-wrap items-center gap-3">
                <span className="text-slate-600">{COPY.image}</span>
                <input ref={fileRef} type="file" accept="image/png,image/jpeg" hidden onChange={(e) => void pickImage(e.target.files?.[0])} />
                <Button size="small" variant="outlined" disabled={!canEdit || uploadOff || uploading} onClick={() => fileRef.current?.click()}>
                  {uploading ? "Uploading…" : imageUrl ? "Replace image" : "Upload image"}
                </Button>
                {imageUrl && (
                  <>
                    <img src={imageUrl} alt="Push image preview" className="h-12 w-12 rounded-sm border border-slate-300 object-cover" />
                    <Button size="small" color="error" disabled={!canEdit} onClick={() => { setImageUrl(""); setImageError(null); }}>Remove</Button>
                  </>
                )}
                <span className={`w-full text-sm ${imageError || uploadOff ? "text-red-700" : "text-slate-500"}`}>
                  {imageError ?? (uploadOff ? COPY.imageOff : COPY.imageHint)}
                </span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-slate-600">Variables</span>
              {(item?.variables ?? []).map((v) => <span key={v} className="rounded-full border border-slate-300 px-3 py-0.5 text-sm">{`{${v}}`}</span>)}
              <span className="flex-1" />
              {item && <span className="text-sm text-slate-500">{item.variants.find((v) => v.variant === variant)?.tone ?? ""} · T:{en.title.length} B:{en.body.length}</span>}
            </div>
            {shown && (
              <div className="flex flex-col gap-2 border-t border-slate-100 pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm text-slate-600">{loc.toUpperCase()} v{shown.version}</span>
                  <Badge tone={TONE[shown.status]}>{shown.status}</Badge>
                  {shown.lint.filter((l) => l.level === "error").map((l, i) => <Badge key={i} tone="bad">{l.message}</Badge>)}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="small" variant="outlined" disabled={!canEdit || busy || shown.status !== "draft"}
                    onClick={() => void run(() => submitTemplate(shown.id), "Submitted for review")}>Submit for review</Button>
                  <TextField size="small" type="password" label="Your password" value={password} autoComplete="current-password"
                    onChange={(e) => setPassword(e.target.value)} sx={{ width: 220 }} />
                  <Button size="small" variant="contained" disabled={!canApprove || busy || !password || (shown.status !== "draft" && shown.status !== "review") || (!!me && shown.created_by === me)}
                    title={!!me && shown.created_by === me ? "You drafted this version; the same login can't approve it." : undefined}
                    onClick={() => void run(() => approveTemplate(shown.id, password), "Approved").then((ok) => ok && setPassword(""))}>Approve</Button>
                  <Button size="small" color="error" disabled={!canEdit || busy}
                    onClick={() => setArchiving(shown)}>Archive</Button>
                </div>
              </div>
            )}
          </Panel>
        </div>
        <div className="flex-[1_1_400px] min-w-0 flex flex-col gap-4">
          {nt && (
            <Panel label={`${COPY.history} · ${nt} · ${variant}`}>
              <Table head={["Locale", "Version", "Status", "Tone", "Saved"]}>
                {templates
                  .filter((t) => t.nt === nt && t.variant === variant)
                  .sort((a, b) => b.version - a.version || a.locale.localeCompare(b.locale))
                  .map((t) => (
                    <tr key={t.id}>
                      <td>{t.locale.toUpperCase()}</td>
                      <td>v{t.version}</td>
                      <td><Badge tone={TONE[t.status]}>{t.status}</Badge></td>
                      <td>{t.tone ?? "—"}{t.image_url ? " · image" : ""}</td>
                      <td className="whitespace-nowrap">{formatPushDate(t.created_at)}</td>
                    </tr>
                  ))}
              </Table>
            </Panel>
          )}
          <Panel label="Preview · EN and AR">
            <PhonePreview pushes={[{ title: en.title, body: en.body }, { title: ar.title || en.title, body: ar.body || en.body, rtl: true }]} />
            <p className="text-sm text-slate-500">Arabic shows English until it is filled. Drop names are authored in both languages.</p>
          </Panel>
        </div>
      </div>
      <ConfirmDialog open={!!archiving} busy={busy} confirmLabel="Archive"
        title={`Archive ${archiving ? `${archiving.nt} · ${archiving.variant} ${archiving.locale.toUpperCase()} v${archiving.version}` : ""}`}
        onClose={() => setArchiving(null)}
        onConfirm={() => {
          if (archiving) void run(() => archiveTemplate(archiving.id), "Archived").then((ok) => ok && setArchiving(null));
        }}>
        {archiving?.status === "approved" ? "This is the approved version, so archiving takes it out of use. " : ""}
        The game cannot un-archive a version; to bring the copy back, save it as a new version.
      </ConfirmDialog>
    </NotifPage>
  );
};

type Row = { nt: string; variant: string; en?: NotifTemplate; ar?: NotifTemplate };

/** One row per NT · variant: its newest (non-archived) version per locale. */
function rowsOf(templates: NotifTemplate[]): Row[] {
  const map = new Map<string, Row>();
  for (const t of templates) {
    if (t.status === "archived") continue;
    const key = `${t.nt}-${t.variant}`;
    const row = map.get(key) ?? { nt: t.nt, variant: t.variant };
    if (!row[t.locale] || row[t.locale]!.version < t.version) row[t.locale] = t;
    map.set(key, row);
  }
  return [...map.values()].sort((a, b) => (a.nt + a.variant).localeCompare(b.nt + b.variant));
}

export default NotifTemplates;
