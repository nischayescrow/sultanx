import { useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import type { RootState } from "../../../store/store";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import TextField from "@mui/material/TextField";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import Paper from "@mui/material/Paper";
import toast from "react-hot-toast";
import { PaginationOption } from "../../../components/common/Constants";
import MyDialog from "../../../components/ui/MyDialog";
import {
  approveCampaign,
  fetchCampaignReview,
  returnCampaign,
  searchCampaigns,
} from "../services/push-notification.service";
import {
  apiError,
  formatPushDate,
  type PushCampaign,
  type PushPreview,
} from "../push-notification.type";
import { canPush } from "../push-access";
import ArabicPhonePreview from "./ArabicPhonePreview";

const EXPIRING = new Set([
  "NT-008",
  "NT-009",
  "NT-011",
  "NT-015",
  "NT-017",
  "NT-018",
  "NT-028",
]);
const VARIABLE = /\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g;
const BANNED = /last chance|hurry|now or never/i;

const applyVars = (text: string, values: Record<string, string>) =>
  text.replace(VARIABLE, (match, name: string) =>
    values[name]?.trim() ? values[name].trim() : match,
  );

const variableNames = (campaign: PushCampaign) => {
  const source = [
    campaign.titleEn,
    campaign.bodyEn,
    campaign.ctaEn,
    campaign.titleAr,
    campaign.bodyAr,
    campaign.ctaAr,
  ]
    .filter(Boolean)
    .join("\n");
  return [...new Set([...source.matchAll(VARIABLE)].map((match) => match[1]))];
};

const liveIssues = (campaign: PushCampaign, values: Record<string, string>) => {
  const titleEn = applyVars(campaign.titleEn, values).trim();
  const bodyEn = applyVars(campaign.bodyEn, values).trim();
  const ctaEn = applyVars(campaign.ctaEn ?? "", values).trim();
  const titleAr = applyVars(campaign.titleAr, values).trim();
  const bodyAr = applyVars(campaign.bodyAr, values).trim();
  const ctaAr = applyVars(campaign.ctaAr ?? "", values).trim();
  const english = `${titleEn}\n${bodyEn}\n${ctaEn}`;
  const arabic = `${titleAr}\n${bodyAr}\n${ctaAr}`;
  const issues: string[] = [];

  if (!titleEn || !bodyEn) issues.push("English title and body are required");
  if (!titleAr || !bodyAr) issues.push("Arabic title and body are required");

  const used = new Set<string>();
  for (const match of `${english}\n${arabic}`.matchAll(VARIABLE)) {
    used.add(match[1]);
  }
  for (const name of used) issues.push(`Fill {${name}} before approval`);

  if (
    campaign.ntId &&
    !EXPIRING.has(campaign.ntId) &&
    (BANNED.test(english) || BANNED.test(arabic))
  ) {
    issues.push(
      "Remove “last chance”, “hurry”, and “now or never” unless this notification is an auction, rental, showroom rotation, or season expiry",
    );
  }

  return issues;
};

const formatWhen = (value?: string | null) =>
  formatPushDate(value, "As soon as it is approved");

const CampaignReview = () => {
  const [rows, setRows] = useState<PushCampaign[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 10,
  });
  const [selected, setSelected] = useState<PushCampaign | null>(null);
  const [audience, setAudience] = useState<PushPreview | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [templateCopy, setTemplateCopy] = useState<{
    titleEn: string;
    bodyEn: string;
    titleAr: string;
    bodyAr: string;
  } | null>(null);
  const role = useSelector((state: RootState) => state.user.data?.role);
  const canApprove = canPush(role, "approve");

  const load = async () => {
    setLoading(true);
    try {
      const res = await searchCampaigns(
        "",
        "6",
        paginationModel.pageSize,
        paginationModel.page,
      );
      setRows(res.data.data ?? []);
      setTotal(res.data.total ?? 0);
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [paginationModel.page, paginationModel.pageSize]);

  const openReview = async (id: string) => {
    try {
      const res = await fetchCampaignReview(id);
      setSelected(res.data.data);
      setAudience(res.data.audience ?? null);
      setTemplateCopy(res.data.template ?? null);
      setValues({});
      setComment("");
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    }
  };

  const names = selected ? variableNames(selected) : [];
  const issues = useMemo(
    () => (selected ? liveIssues(selected, values) : []),
    [selected, values],
  );

  const rendered = (text: string | null | undefined) =>
    applyVars(text ?? "", values);

  const close = () => {
    if (busy) return;
    setSelected(null);
    setAudience(null);
  };

  const onApprove = async () => {
    if (!selected || issues.length) return;
    setBusy(true);
    try {
      const variables = names
        .map((key) => ({ key, value: (values[key] ?? "").trim() }))
        .filter((entry) => entry.value);
      const res = await approveCampaign(selected.id, { variables });
      toast.success(res.data.message);
      setSelected(null);
      setAudience(null);
      await load();
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  const onReturn = async () => {
    if (!selected || !comment.trim()) return;
    setBusy(true);
    try {
      const res = await returnCampaign(selected.id, comment.trim());
      toast.success(res.data.message);
      setSelected(null);
      setAudience(null);
      await load();
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  const columns: GridColDef<PushCampaign>[] = [
    { field: "ntId", headerName: "Type", width: 110 },
    { field: "titleEn", headerName: "Title", flex: 1, minWidth: 180 },
    { field: "audienceLabel", headerName: "Audience", flex: 1, minWidth: 160 },
    {
      field: "scheduledAt",
      headerName: "Schedule",
      width: 230,
      valueFormatter: (value) => formatWhen(value as string | null),
    },
    { field: "createdByName", headerName: "Submitted by", width: 160 },
    {
      field: "actions",
      headerName: "",
      width: 120,
      sortable: false,
      renderCell: (params) => (
        <Button size="small" onClick={() => void openReview(params.row.id)}>
          Review
        </Button>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-3">
      <Paper className="w-full" sx={{ height: 520 }}>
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
          localeText={{ noRowsLabel: "No campaigns are waiting for review." }}
        />
      </Paper>

      <MyDialog
        open={!!selected}
        onClose={close}
        headerText={selected?.titleEn ?? "Review"}
      >
        {selected && (
          <div className="w-[min(820px,92vw)] p-6 flex flex-col gap-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-md border border-slate-200 px-4 py-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Audience
                </p>
                <p className="mt-1 font-semibold">{selected.audienceLabel}</p>
                <p className="mt-1 text-sm text-slate-600">
                  {selected.ntId} variant {selected.templateVariant || "A"}
                </p>
              </div>
              <div className="rounded-md border border-slate-200 px-4 py-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Players
                </p>
                <p className="text-2xl font-bold mt-1">
                  {audience?.audienceSize ?? "—"}
                </p>
                <p className="text-sm text-slate-600">
                  {audience?.deliverable ?? "—"} with a device token
                </p>
              </div>
              <div className="rounded-md border border-slate-200 px-4 py-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Schedule
                </p>
                <p className="mt-1 font-semibold">{formatWhen(selected.scheduledAt)}</p>
                {selected.holdoutPercent != null && (
                  <p className="mt-1 text-sm text-slate-600">
                    Holdout {selected.holdoutPercent}% is kept out of the send
                  </p>
                )}
                <p className="mt-1 text-sm text-slate-600">
                  This will attempt {audience?.deliverable ?? "—"} sends
                </p>
                {selected.firstApprovedBy && (
                  <p className="mt-1 text-sm text-slate-600">
                    Waiting for a second approval from a different Admin or Lead
                  </p>
                )}
              </div>
            </div>

            {names.length > 0 && (
              <div className="flex flex-col gap-3">
                <p className="text-sm font-semibold">Fill variables</p>
                {names.map((name) => (
                  <TextField
                    key={name}
                    label={`{${name}}`}
                    value={values[name] ?? ""}
                    onChange={(event) =>
                      setValues((current) => ({
                        ...current,
                        [name]: event.target.value,
                      }))
                    }
                    slotProps={{ htmlInput: { maxLength: 80 } }}
                  />
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-md border border-slate-200 px-4 py-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  English
                </p>
                <p className="mt-2 font-semibold">{rendered(selected.titleEn)}</p>
                <p className="text-xs text-slate-500">
                  {rendered(selected.titleEn).length}/120 characters
                </p>
                <p className="mt-1 text-sm whitespace-pre-wrap">
                  {rendered(selected.bodyEn)}
                </p>
                <p className="text-xs text-slate-500">
                  {rendered(selected.bodyEn).length}/500 characters
                </p>
                {templateCopy && (
                  <p className="mt-2 text-xs text-slate-500">
                    Template: {templateCopy.titleEn} — {templateCopy.bodyEn}
                  </p>
                )}
                {selected.ctaEn && (
                  <p className="mt-2 text-sm font-semibold text-slate-700">
                    {rendered(selected.ctaEn)}
                  </p>
                )}
              </div>
              <div
                className="rounded-md border border-slate-200 px-4 py-3"
                dir="rtl"
              >
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Arabic
                </p>
                <p className="mt-2 font-semibold">{rendered(selected.titleAr)}</p>
                <p className="text-xs text-slate-500">
                  {rendered(selected.titleAr).length}/120 characters
                </p>
                <p className="mt-1 text-sm whitespace-pre-wrap">
                  {rendered(selected.bodyAr)}
                </p>
                <p className="text-xs text-slate-500">
                  {rendered(selected.bodyAr).length}/500 characters
                </p>
                {templateCopy && (
                  <p className="mt-2 text-xs text-slate-500">
                    Template: {templateCopy.titleAr} — {templateCopy.bodyAr}
                  </p>
                )}
                {selected.ctaAr && (
                  <p className="mt-2 text-sm font-semibold text-slate-700">
                    {rendered(selected.ctaAr)}
                  </p>
                )}
              </div>
            </div>

            <ArabicPhonePreview
              title={rendered(selected.titleAr)}
              body={rendered(selected.bodyAr)}
              cta={rendered(selected.ctaAr ?? "")}
            />

            {issues.length > 0 && (
              <ul className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 list-disc pl-8">
                {issues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            )}

            <div className="flex flex-wrap gap-3">
              <Button
                variant="contained"
                disabled={busy || issues.length > 0 || !canApprove}
                onClick={() => void onApprove()}
              >
                {busy ? <CircularProgress size={18} color="inherit" /> : "Approve"}
              </Button>
            </div>

            <div className="flex flex-col gap-3 border-t border-slate-200 pt-4">
              <TextField
                label="Send back with a comment"
                value={comment}
                onChange={(event) => setComment(event.target.value)}
                multiline
                minRows={2}
                slotProps={{ htmlInput: { maxLength: 500 } }}
              />
              <Button
                variant="outlined"
                color="warning"
                className="self-start"
                disabled={busy || !comment.trim()}
                onClick={() => void onReturn()}
              >
                Send back to draft
              </Button>
            </div>
          </div>
        )}
      </MyDialog>
    </div>
  );
};

export default CampaignReview;
