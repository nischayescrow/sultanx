import { useEffect, useId, useRef, useState } from "react";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import toast from "react-hot-toast";
import { FiImage, FiPlus, FiUpload, FiX } from "react-icons/fi";
import { HiDotsVertical } from "react-icons/hi";
import { IoSearch } from "react-icons/io5";
import { PaginationOption } from "../../../components/common/Constants";
import MyDialog from "../../../components/ui/MyDialog";
import { apiError } from "../push-notification.type";
import {
  archiveTemplate,
  createTemplate,
  createTemplateVersion,
  fetchTemplate,
  fetchTemplateCatalog,
  searchTemplates,
  submitTemplate,
  uploadTemplateImage,
} from "../services/template.service";
import ArabicPhonePreview from "./ArabicPhonePreview";
import {
  localeLabel,
  templateStatusLabel,
  unknownTemplateVariables,
  type NotificationCatalogItem,
  type NotificationTemplate,
} from "../template.type";

type LocaleDraft = {
  title: string;
  body: string;
  cta: string;
  deepLink: string;
  imageUrl: string;
  tone: string;
};

type Dialog =
  | { type: "create" }
  | { type: "version"; row: NotificationTemplate }
  | { type: "view"; row: NotificationTemplate }
  | { type: "submit"; row: NotificationTemplate }
  | { type: "archive"; row: NotificationTemplate }
  | null;

const blankLocale = (deepLink = ""): LocaleDraft => ({
  title: "",
  body: "",
  cta: "",
  deepLink,
  imageUrl: "",
  tone: "",
});

const statusTone = (status: number) => {
  if (status === 1) return "bg-amber-100 text-amber-800";
  if (status === 2) return "bg-emerald-100 text-emerald-800";
  if (status === 3) return "bg-slate-200 text-slate-600";
  return "bg-slate-100 text-slate-700";
};

const filled = (draft: LocaleDraft) =>
  Boolean(draft.title.trim() || draft.body.trim() || draft.cta.trim());

const complete = (draft: LocaleDraft) =>
  Boolean(draft.title.trim() && draft.body.trim() && draft.cta.trim());

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
const IMAGE_MAX_BYTES = 2_000_000;

const fileError = (file: File) => {
  if (!IMAGE_TYPES.includes(file.type)) {
    return "Use a PNG, JPEG, or WebP file";
  }
  if (file.size > IMAGE_MAX_BYTES) {
    return "Image must be 2 MB or smaller";
  }
  return "";
};

const TemplateImageField = ({
  value,
  disabled,
  onChange,
}: {
  value: string;
  disabled?: boolean;
  onChange: (imageUrl: string) => void;
}) => {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const preview = value.trim().startsWith("https://") ? value.trim() : "";

  const pickFile = async (file?: File) => {
    if (!file || disabled || uploading) return;
    const problem = fileError(file);
    if (problem) {
      toast.error(problem);
      return;
    }
    setUploading(true);
    try {
      const res = await uploadTemplateImage(file);
      const imageUrl = res.data?.data?.imageUrl as string | undefined;
      if (imageUrl) onChange(imageUrl);
    } catch (error: unknown) {
      toast.error(apiError(error));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-semibold text-slate-700">Notification image</p>
      {preview ? (
        <div className="relative overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
          <img
            src={preview}
            alt="Notification image"
            className="h-36 w-full object-cover"
          />
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-black/55 px-3 py-2">
            <p className="truncate text-xs text-white" title={preview}>
              {preview}
            </p>
            <button
              type="button"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-slate-700"
              aria-label="Remove image"
              disabled={disabled || uploading}
              onClick={() => onChange("")}
            >
              <FiX />
            </button>
          </div>
        </div>
      ) : (
        <label
          htmlFor={inputId}
          className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed px-4 py-6 text-center ${
            dragging
              ? "border-primary bg-blue-50"
              : "border-slate-300 bg-slate-50 hover:border-slate-400"
          } ${disabled || uploading ? "pointer-events-none opacity-60" : ""}`}
          onDragOver={(event) => {
            event.preventDefault();
            if (!disabled && !uploading) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            void pickFile(event.dataTransfer.files?.[0]);
          }}
        >
          {uploading ? (
            <CircularProgress size={22} />
          ) : (
            <FiUpload className="text-2xl text-slate-500" />
          )}
          <p className="text-sm font-semibold text-slate-700">
            {uploading ? "Uploading…" : "Drop an image here, or browse"}
          </p>
          <p className="text-xs text-slate-500">PNG, JPEG, or WebP · up to 2 MB</p>
        </label>
      )}
      <input
        id={inputId}
        ref={inputRef}
        className="absolute h-0 w-0 overflow-hidden opacity-0"
        type="file"
        accept="image/png,image/jpeg,image/webp"
        disabled={disabled || uploading}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          void pickFile(file);
        }}
      />
      {preview && (
        <div className="flex gap-2">
          <Button
            size="small"
            variant="outlined"
            startIcon={<FiImage />}
            disabled={disabled || uploading}
            onClick={() => inputRef.current?.click()}
          >
            Replace
          </Button>
        </div>
      )}
      <TextField
        size="small"
        fullWidth
        label="Or paste an image URL"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled || uploading}
        placeholder="https://"
        helperText="Public https link. Uploads fill this field automatically."
      />
    </div>
  );
};

const TemplatePreview = ({
  locale,
  draft,
}: {
  locale: "en" | "ar";
  draft: LocaleDraft;
}) => (
  <div
    dir={locale === "ar" ? "rtl" : "ltr"}
    lang={locale}
    className="border border-slate-200 rounded-lg bg-slate-50 p-4 flex flex-col gap-2"
  >
    <p className="text-xs font-semibold text-slate-500">
      {locale === "ar" ? "Arabic preview" : "English preview"}
    </p>
    {draft.imageUrl.trim().startsWith("https://") && (
      <img
        src={draft.imageUrl.trim()}
        alt=""
        className="w-full h-28 object-cover rounded-md bg-white"
      />
    )}
    <p className="font-semibold">{draft.title.trim() || "Title"}</p>
    <p className="text-sm whitespace-pre-wrap">{draft.body.trim() || "Body"}</p>
    <p className="text-sm font-semibold text-primary">
      {draft.cta.trim() || "Button"}
    </p>
  </div>
);

const TemplateActions = ({
  row,
  onView,
  onVersion,
  onSubmit,
  onArchive,
}: {
  row: NotificationTemplate;
  onView: () => void;
  onVersion: () => void;
  onSubmit: () => void;
  onArchive: () => void;
}) => {
  const [anchor, setAnchor] = useState<null | HTMLElement>(null);
  const open = Boolean(anchor);
  const close = () => setAnchor(null);
  const run = (action: () => void) => {
    close();
    action();
  };

  return (
    <div className="w-full h-full flex justify-center items-center">
      <button
        type="button"
        aria-label="Template actions"
        aria-haspopup="true"
        aria-expanded={open ? "true" : undefined}
        onClick={(event) => {
          event.preventDefault();
          setAnchor(event.currentTarget);
        }}
        className="w-full h-full flex justify-center items-center cursor-pointer text-xl p-2"
      >
        <HiDotsVertical />
      </button>
      <Menu
        anchorEl={anchor}
        open={open}
        onClose={close}
        anchorOrigin={{ vertical: "top", horizontal: "left" }}
        transformOrigin={{ vertical: "top", horizontal: "left" }}
      >
        <MenuItem onClick={() => run(onView)}>View</MenuItem>
        <MenuItem onClick={() => run(onVersion)}>New version</MenuItem>
        {row.status === 0 && (
          <MenuItem onClick={() => run(onSubmit)}>Submit for review</MenuItem>
        )}
        {row.status !== 3 && (
          <MenuItem onClick={() => run(onArchive)} sx={{ color: "error.main" }}>
            Archive
          </MenuItem>
        )}
      </Menu>
    </div>
  );
};

const TemplateLibrary = () => {
  const [catalog, setCatalog] = useState<NotificationCatalogItem[]>([]);
  const [rows, setRows] = useState<NotificationTemplate[]>([]);
  const [total, setTotal] = useState(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 10,
  });
  const [searchText, setSearchText] = useState("");
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [arabicChecked, setArabicChecked] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [detail, setDetail] = useState<NotificationTemplate | null>(null);
  const [ntId, setNtId] = useState("");
  const [variant, setVariant] = useState("A");
  const [localeTab, setLocaleTab] = useState<"en" | "ar">("en");
  const [english, setEnglish] = useState<LocaleDraft>(blankLocale());
  const [arabic, setArabic] = useState<LocaleDraft>(blankLocale());
  const [versionDraft, setVersionDraft] = useState<LocaleDraft>(blankLocale());
  const [catalogLink, setCatalogLink] = useState("");

  const selected = catalog.find((item) => item.id === ntId) ?? null;

  const load = async (
    text = searchText,
    statusFilter = status,
    page = paginationModel.page,
    pageSize = paginationModel.pageSize,
  ) => {
    setLoading(true);
    try {
      const res = await searchTemplates(text, statusFilter, pageSize, page);
      setRows(res.data.data ?? []);
      setTotal(res.data.total ?? 0);
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchTemplateCatalog()
      .then((res) => setCatalog(res.data.data ?? []))
      .catch((error) => {
        if (error?.response?.status !== 401) toast.error(apiError(error));
      });
  }, []);

  useEffect(() => {
    void load();
  }, [paginationModel.page, paginationModel.pageSize]);

  const closeDialog = () => {
    setDialog(null);
    setDetail(null);
    setSaving(false);
  };

  const openCreate = () => {
    const first = catalog[0];
    setNtId(first?.id ?? "");
    setVariant("A");
    setLocaleTab("en");
    setCatalogLink(first?.deepLink ?? "");
    setEnglish(blankLocale(first?.deepLink ?? ""));
    setArabic(blankLocale(first?.deepLink ?? ""));
    setDialog({ type: "create" });
  };

  const onCatalogChange = (id: string) => {
    const item = catalog.find((entry) => entry.id === id);
    const nextLink = item?.deepLink ?? "";
    setNtId(id);
    setEnglish((current) => ({
      ...current,
      deepLink:
        !current.deepLink || current.deepLink === catalogLink
          ? nextLink
          : current.deepLink,
    }));
    setArabic((current) => ({
      ...current,
      deepLink:
        !current.deepLink || current.deepLink === catalogLink
          ? nextLink
          : current.deepLink,
    }));
    setCatalogLink(nextLink);
  };

  const applySheetCopy = () => {
    const copy = selected?.references?.[variant];
    if (!copy) return;
    const apply = (current: LocaleDraft): LocaleDraft => ({
      ...current,
      title: copy.title,
      body: copy.body,
      cta: copy.cta,
      tone: copy.tone,
    });
    if (localeTab === "ar") setArabic(apply);
    else setEnglish(apply);
  };

  const localeProblems = (draft: LocaleDraft, allowed: string[]) => {
    const unknown = unknownTemplateVariables(
      `${draft.title}\n${draft.body}\n${draft.cta}`,
      allowed,
    );
    if (unknown.length) return `Unknown variable {${unknown[0]}}`;
    const image = draft.imageUrl.trim();
    if (image && !image.startsWith("https://")) {
      return "Image link must be a public https URL";
    }
    return "";
  };

  const toPayload = (locale: "en" | "ar", draft: LocaleDraft) => ({
    locale,
    title: draft.title.trim(),
    body: draft.body.trim(),
    cta: draft.cta.trim(),
    deepLink: draft.deepLink.trim(),
    imageUrl: draft.imageUrl.trim(),
    tone: draft.tone.trim(),
  });

  const onCreate = async () => {
    if (!selected) {
      toast.error("Choose a notification type");
      return;
    }
    if (!/^[A-Z]$/.test(variant)) {
      toast.error("Variant must be a single letter");
      return;
    }

    const locales = [
      { locale: "en" as const, draft: english },
      { locale: "ar" as const, draft: arabic },
    ];
    for (const entry of locales) {
      if (filled(entry.draft) && !complete(entry.draft)) {
        toast.error(
          `Finish the ${localeLabel(entry.locale)} title, body, and button, or clear them`,
        );
        return;
      }
      const problem = localeProblems(entry.draft, selected.variables);
      if (complete(entry.draft) && problem) {
        toast.error(problem);
        return;
      }
    }

    const ready = locales.filter((entry) => complete(entry.draft));
    if (!ready.length) {
      toast.error("Add English or Arabic copy before saving");
      return;
    }

    setSaving(true);
    try {
      const res = await createTemplate({
        ntId: selected.id,
        variant,
        locales: ready.map((entry) => toPayload(entry.locale, entry.draft)),
      });
      toast.success(res.data.message);
      closeDialog();
      await load();
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setSaving(false);
    }
  };

  const openVersion = (row: NotificationTemplate) => {
    setVersionDraft({
      title: row.title,
      body: row.body,
      cta: row.cta,
      deepLink: row.deepLink ?? "",
      imageUrl: row.imageUrl ?? "",
      tone: row.tone ?? "",
    });
    setDialog({ type: "version", row });
  };

  const onVersion = async () => {
    if (dialog?.type !== "version") return;
    const item = catalog.find((entry) => entry.id === dialog.row.ntId);
    if (!complete(versionDraft)) {
      toast.error("Title, body, and button are required");
      return;
    }
    const problem = localeProblems(versionDraft, item?.variables ?? dialog.row.variables);
    if (problem) {
      toast.error(problem);
      return;
    }

    setSaving(true);
    try {
      const res = await createTemplateVersion({
        ntId: dialog.row.ntId,
        variant: dialog.row.variant,
        ...toPayload(dialog.row.locale, versionDraft),
      });
      toast.success(res.data.message);
      closeDialog();
      await load();
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setSaving(false);
    }
  };

  const openView = async (row: NotificationTemplate) => {
    setDetail(row);
    setDialog({ type: "view", row });
    try {
      const res = await fetchTemplate(row.id);
      setDetail(res.data.data);
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    }
  };

  const onSubmit = async () => {
    if (dialog?.type !== "submit") return;
    setSaving(true);
    try {
      const res = await submitTemplate({
        ntId: dialog.row.ntId,
        variant: dialog.row.variant,
      });
      toast.success(res.data.message);
      closeDialog();
      await load();
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setSaving(false);
    }
  };

  const onArchive = async () => {
    if (dialog?.type !== "archive") return;
    setSaving(true);
    try {
      const res = await archiveTemplate(dialog.row.id);
      toast.success(res.data.message);
      closeDialog();
      await load();
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setSaving(false);
    }
  };

  const columns: GridColDef[] = [
    {
      field: "ntId",
      headerName: "Type",
      flex: 1.2,
      minWidth: 220,
      valueGetter: (_value, row: NotificationTemplate) =>
        `${row.ntId} ${row.ntName}`,
    },
    { field: "variant", headerName: "Variant", width: 90 },
    {
      field: "locale",
      headerName: "Language",
      width: 110,
      valueGetter: (_value, row: NotificationTemplate) => localeLabel(row.locale),
    },
    { field: "version", headerName: "Version", width: 90 },
    { field: "title", headerName: "Title", flex: 1, minWidth: 180 },
    {
      field: "status",
      headerName: "Status",
      width: 120,
      renderCell: (params) => (
        <span
          className={`px-2 py-1 rounded-md text-xs font-semibold ${statusTone(params.row.status)}`}
        >
          {templateStatusLabel(params.row.status)}
        </span>
      ),
    },
    {
      field: "actions",
      headerName: "Actions",
      width: 80,
      sortable: false,
      filterable: false,
      align: "center",
      headerAlign: "center",
      renderCell: (params) => (
        <TemplateActions
          row={params.row}
          onView={() => void openView(params.row)}
          onVersion={() => openVersion(params.row)}
          onSubmit={() => {
            setArabicChecked(false);
            setDialog({ type: "submit", row: params.row });
          }}
          onArchive={() => setDialog({ type: "archive", row: params.row })}
        />
      ),
    },
  ];

  const activeDraft = localeTab === "ar" ? arabic : english;
  const setActiveDraft = localeTab === "ar" ? setArabic : setEnglish;
  const activeCopy = selected?.references?.[variant];

  const localeFields = (
    draft: LocaleDraft,
    onChange: (next: LocaleDraft) => void,
    allowed: string[],
  ) => {
    const problem = localeProblems(draft, allowed);
    return (
      <div className="flex flex-col gap-3">
        <TextField
          size="small"
          fullWidth
          label="Title"
          value={draft.title}
          onChange={(event) => onChange({ ...draft, title: event.target.value })}
          disabled={saving}
          helperText={`${draft.title.length}/120`}
          slotProps={{ htmlInput: { maxLength: 120 } }}
        />
        <TextField
          size="small"
          fullWidth
          multiline
          minRows={3}
          label="Body"
          value={draft.body}
          onChange={(event) => onChange({ ...draft, body: event.target.value })}
          disabled={saving}
          helperText={`${draft.body.length}/500`}
          slotProps={{ htmlInput: { maxLength: 500 } }}
        />
        <TextField
          size="small"
          fullWidth
          label="Button"
          value={draft.cta}
          onChange={(event) => onChange({ ...draft, cta: event.target.value })}
          disabled={saving}
          helperText={`${draft.cta.length}/40`}
          slotProps={{ htmlInput: { maxLength: 40 } }}
        />
        <TextField
          size="small"
          fullWidth
          label="Deep link"
          value={draft.deepLink}
          onChange={(event) =>
            onChange({ ...draft, deepLink: event.target.value })
          }
          disabled={saving}
        />
        <TemplateImageField
          value={draft.imageUrl}
          disabled={saving}
          onChange={(imageUrl) => onChange({ ...draft, imageUrl })}
        />
        <TextField
          size="small"
          fullWidth
          label="Tone"
          value={draft.tone}
          onChange={(event) => onChange({ ...draft, tone: event.target.value })}
          disabled={saving}
        />
        {problem && <p className="text-sm text-red-600">{problem}</p>}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 w-full">
          <div className="relative w-full min-w-[220px] max-w-[420px]">
            <input
              type="text"
              value={searchText}
              placeholder="Search templates"
              className="border border-slate-200 rounded-sm h-10 px-10 w-full placeholder:font-semibold placeholder:text-sm"
              onChange={(event) => {
                const value = event.target.value;
                setSearchText(value);
                setPaginationModel((current) => ({ ...current, page: 0 }));
                void load(value, status, 0);
              }}
            />
            <span className="h-10 px-2.5 absolute left-0 top-0 flex items-center">
              <IoSearch className="text-lg" />
            </span>
          </div>
          <select
            value={status}
            aria-label="Status"
            className="border border-slate-200 rounded-sm h-10 px-3 min-w-[150px] bg-white text-sm font-semibold"
            onChange={(event) => {
              const value = event.target.value;
              setStatus(value);
              setPaginationModel((current) => ({ ...current, page: 0 }));
              void load(searchText, value, 0);
            }}
          >
            <option value="">All statuses</option>
            <option value="0">Draft</option>
            <option value="1">In review</option>
            <option value="2">Approved</option>
            <option value="3">Archived</option>
          </select>
        </div>
        <button
          type="button"
          className="bg-primary text-center cursor-pointer h-10 px-3 rounded-sm text-white flex items-center gap-1 shrink-0 disabled:opacity-60"
          onClick={openCreate}
          disabled={!catalog.length}
        >
          <FiPlus />
          <span>New template</span>
        </button>
      </div>

      <Paper sx={{ width: "100%" }}>
        <DataGrid
          rows={rows}
          columns={columns}
          loading={loading}
          rowCount={total}
          paginationMode="server"
          paginationModel={paginationModel}
          onPaginationModelChange={setPaginationModel}
          pageSizeOptions={PaginationOption}
          disableRowSelectionOnClick
        />
      </Paper>

      <MyDialog
        open={dialog?.type === "create"}
        onClose={closeDialog}
        headerText="New template"
      >
        <div className="w-[min(68rem,94vw)] p-7 flex flex-col gap-4">
          <div className="grid md:grid-cols-[1.3fr_0.7fr] gap-6">
            <div className="flex flex-col gap-3">
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Notification type
                <select
                  value={ntId}
                  aria-label="Notification type"
                  className="border border-slate-300 rounded-sm h-10 px-3 bg-white font-normal"
                  onChange={(event) => onCatalogChange(event.target.value)}
                  disabled={saving}
                >
                  {catalog.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.id} · {item.name}
                    </option>
                  ))}
                </select>
              </label>
              {selected && (
                <p className="text-sm text-slate-600">
                  {selected.category} · {selected.channel} · {selected.priority}
                </p>
              )}
              <p className="text-sm text-slate-600">
                Save English, Arabic, or both. To add the other language later,
                create again for the same type and variant and fill only that
                language.
              </p>
              <TextField
                size="small"
                label="Variant"
                value={variant}
                onChange={(event) =>
                  setVariant(event.target.value.toUpperCase().slice(0, 1))
                }
                disabled={saving}
                slotProps={{ htmlInput: { maxLength: 1 } }}
              />
              {selected?.references && (
                <p className="text-xs text-slate-600">
                  GDD variants:{" "}
                  {Object.entries(selected.references)
                    .map(([key, copy]) => (copy?.label ? `${key} · ${copy.label}` : key))
                    .join(", ")}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {(selected?.variables ?? []).map((name) => (
                  <span
                    key={name}
                    className="px-2 py-1 rounded-md bg-slate-100 text-xs font-semibold"
                  >
                    {`{${name}}`}
                  </span>
                ))}
                {selected && selected.variables.length === 0 && (
                  <span className="text-sm text-slate-500">No variables</span>
                )}
              </div>
              <div className="flex gap-2">
                {(["en", "ar"] as const).map((locale) => (
                  <button
                    key={locale}
                    type="button"
                    className={`px-4 py-2 rounded-md text-sm font-semibold ${
                      localeTab === locale
                        ? "bg-primary text-white"
                        : "bg-slate-100"
                    }`}
                    onClick={() => setLocaleTab(locale)}
                  >
                    {localeLabel(locale)}
                  </button>
                ))}
              </div>
              {activeCopy && (
                <button
                  type="button"
                  className="self-start text-sm font-semibold text-primary cursor-pointer"
                  onClick={applySheetCopy}
                  disabled={saving}
                >
                  Use sheet copy
                </button>
              )}
              {localeFields(activeDraft, setActiveDraft, selected?.variables ?? [])}
            </div>
            <TemplatePreview locale={localeTab} draft={activeDraft} />
          </div>
          <div className="flex gap-4">
            <Button fullWidth variant="outlined" onClick={closeDialog} disabled={saving}>
              Cancel
            </Button>
            <Button fullWidth variant="contained" onClick={() => void onCreate()} disabled={saving}>
              {saving ? <CircularProgress size={18} color="inherit" /> : "Save draft"}
            </Button>
          </div>
        </div>
      </MyDialog>

      <MyDialog
        open={dialog?.type === "version"}
        onClose={closeDialog}
        headerText={
          dialog?.type === "version"
            ? `New ${localeLabel(dialog.row.locale)} version`
            : "New version"
        }
      >
        {dialog?.type === "version" && (
          <div className="w-[min(68rem,94vw)] p-7 flex flex-col gap-4">
            <p className="text-sm text-slate-600">
              {dialog.row.ntId} · {dialog.row.ntName} · variant {dialog.row.variant}.
              Version {dialog.row.version} stays as it is.
            </p>
            <div className="flex flex-wrap gap-2">
              {dialog.row.variables.map((name) => (
                <span
                  key={name}
                  className="px-2 py-1 rounded-md bg-slate-100 text-xs font-semibold"
                >
                  {`{${name}}`}
                </span>
              ))}
            </div>
            <div className="grid md:grid-cols-[1.3fr_0.7fr] gap-6">
              {localeFields(
                versionDraft,
                setVersionDraft,
                dialog.row.variables,
              )}
              <TemplatePreview locale={dialog.row.locale} draft={versionDraft} />
            </div>
            <div className="flex gap-4">
              <Button fullWidth variant="outlined" onClick={closeDialog} disabled={saving}>
                Cancel
              </Button>
              <Button
                fullWidth
                variant="contained"
                onClick={() => void onVersion()}
                disabled={saving}
              >
                {saving ? <CircularProgress size={18} color="inherit" /> : "Save version"}
              </Button>
            </div>
          </div>
        )}
      </MyDialog>

      <MyDialog
        open={dialog?.type === "view"}
        onClose={closeDialog}
        headerText="Template"
      >
        {detail && (
          <div className="w-[min(52rem,94vw)] p-7 flex flex-col gap-4">
            <div className="flex flex-wrap gap-2 text-sm">
              <span className="font-semibold">
                {detail.ntId} · {detail.ntName}
              </span>
              <span>Variant {detail.variant}</span>
              <span>{localeLabel(detail.locale)}</span>
              <span>Version {detail.version}</span>
              <span
                className={`px-2 py-0.5 rounded-md text-xs font-semibold ${statusTone(detail.status)}`}
              >
                {templateStatusLabel(detail.status)}
              </span>
            </div>
            <p className="text-sm text-slate-600">
              {detail.category} · {detail.channel} · {detail.priority}
              {detail.createdByName ? ` · ${detail.createdByName}` : ""}
            </p>
            <TemplatePreview
              locale={detail.locale}
              draft={{
                title: detail.title,
                body: detail.body,
                cta: detail.cta,
                deepLink: detail.deepLink ?? "",
                imageUrl: detail.imageUrl ?? "",
                tone: detail.tone ?? "",
              }}
            />
            <div className="text-sm flex flex-col gap-1">
              <p>Deep link: {detail.deepLink || "—"}</p>
              <p>Image: {detail.imageUrl || "—"}</p>
              <p>Tone: {detail.tone || "—"}</p>
            </div>
            {!!detail.versions?.length && (
              <div className="flex flex-col gap-2">
                <p className="font-semibold text-sm">Versions</p>
                {detail.versions.map((version) => (
                  <div
                    key={version.id}
                    className="flex items-center justify-between gap-3 text-sm border border-slate-200 rounded-md px-3 py-2"
                  >
                    <span>
                      v{version.version} · {version.title}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-xs font-semibold ${statusTone(version.status)}`}
                    >
                      {templateStatusLabel(version.status)}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <Button variant="outlined" onClick={closeDialog}>
              Close
            </Button>
          </div>
        )}
      </MyDialog>

      <MyDialog
        open={dialog?.type === "submit"}
        onClose={closeDialog}
        headerText="Submit for review"
      >
        {dialog?.type === "submit" && (
          <div className="w-[min(32rem,92vw)] p-7 flex flex-col gap-4">
            <p className="text-sm">
              This sends the latest English and Arabic drafts of {dialog.row.ntId}{" "}
              variant {dialog.row.variant} to review. Both languages must already
              be drafts. Open the Arabic preview before submitting.
            </p>
            <ArabicPhonePreview
              title={
                rows.find(
                  (row) =>
                    row.ntId === dialog.row.ntId &&
                    row.variant === dialog.row.variant &&
                    row.locale === "ar",
                )?.title ?? dialog.row.title
              }
              body={
                rows.find(
                  (row) =>
                    row.ntId === dialog.row.ntId &&
                    row.variant === dialog.row.variant &&
                    row.locale === "ar",
                )?.body ?? dialog.row.body
              }
              cta={
                rows.find(
                  (row) =>
                    row.ntId === dialog.row.ntId &&
                    row.variant === dialog.row.variant &&
                    row.locale === "ar",
                )?.cta
              }
            />
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input
                type="checkbox"
                checked={arabicChecked}
                onChange={(event) => setArabicChecked(event.target.checked)}
              />
              I checked the Arabic preview
            </label>
            <div className="flex gap-4">
              <Button fullWidth variant="outlined" onClick={closeDialog} disabled={saving}>
                Cancel
              </Button>
              <Button
                fullWidth
                variant="contained"
                onClick={() => void onSubmit()}
                disabled={saving || !arabicChecked}
              >
                {saving ? <CircularProgress size={18} color="inherit" /> : "Submit"}
              </Button>
            </div>
          </div>
        )}
      </MyDialog>

      <MyDialog
        open={dialog?.type === "archive"}
        onClose={closeDialog}
        headerText="Archive version"
      >
        {dialog?.type === "archive" && (
          <div className="w-[min(32rem,92vw)] p-7 flex flex-col gap-4">
            <p className="text-sm">
              Archive {localeLabel(dialog.row.locale)} version {dialog.row.version} of{" "}
              {dialog.row.ntId} variant {dialog.row.variant}? It stays in the
              version history.
            </p>
            <div className="flex gap-4">
              <Button fullWidth variant="outlined" onClick={closeDialog} disabled={saving}>
                Cancel
              </Button>
              <Button
                fullWidth
                variant="contained"
                color="error"
                onClick={() => void onArchive()}
                disabled={saving}
              >
                {saving ? <CircularProgress size={18} color="inherit" /> : "Archive"}
              </Button>
            </div>
          </div>
        )}
      </MyDialog>
    </div>
  );
};

export default TemplateLibrary;
