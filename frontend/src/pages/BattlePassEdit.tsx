import { ROLE_LABEL } from "../lib/access/role-labels";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useBlocker, useNavigate, useSearchParams } from "react-router-dom";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import toast from "react-hot-toast";
import ArabicField from "../features/game-config/components/ArabicField";
import { NumberField, Toggle } from "../features/game-config/components/fields";
import { diffPayloads } from "../features/game-config/config-diff";
import { httpStatus } from "../features/game-config/datetime";
import type { ConfigIssue } from "../features/game-config/game-config.type";
import { createGameConfigDraft } from "../features/game-config/services/game-config.service";
import { apiError } from "../features/push-notification/push-notification.type";
import PassDraftBar from "../features/battle-pass/components/PassDraftBar";
import {
  dayOneBuyout,
  approvalPreview,
  blankPass,
  blankText,
  chapterTabs,
  duplicateItems,
  graceEndsLabel,
  monthLabel,
  passChecks,
  passStatus,
  RARITY_COLOR,
  rarityLabel,
  seasonOf,
  sendBlockers,
  tierChanges,
  validatePass,
  withPass,
  plusOf,
  plusExtra,
  plusSeparate,
  bf30Prices,
  placeholderOf,
  needsRelay,
  relayTo30,
  passesWithTenPack,
} from "../features/battle-pass/battle-pass.logic";
import {
  BP_CHAPTERS,
  BP_CHAPTER_SIZE,
  BP_TIERS,
  type BpChapter,
  type BpPass,
  type BpPlaceholder,
  type BpTier,
  SHIPPED_THEMES,
} from "../features/battle-pass/battle-pass.type";
import { BATTLE_PASSES_KEY, useBattlePassData } from "../features/battle-pass/useBattlePassData";
import RingLoader from "../components/common/loader/RingLoader";
import PassPicker, { type PassOption, type PassOptionTone } from "../features/battle-pass/components/PassPicker";
import { EmptyNumbersProvider } from "../features/game-config/components/EmptyNumbers";

type Data = ReturnType<typeof useBattlePassData>;

const TONE_ICON = { ok: "✓", warn: "!", info: "i" } as const;
const TONE_COLOR = { ok: "#5ed096", warn: "#f0be5a", info: "#78dcec" } as const;
const MAX_LISTED_CHANGES = 12;
/** DriftGame `battle-passes.schema.ts`: 5 chapters of 6 tiers (BF30). */
const MAX_CHAPTERS = BP_CHAPTERS;

const STATUS_TONE: Record<string, PassOptionTone> = { live: "success", scheduled: "info", grace: "warning" };

/** QA-012: readable names for the non-tier fields in Review change (raw paths were `chapters[0].name.ar`). */
const FIELD_LABEL: Record<string, string> = {
  id: "Pass ID",
  month: "Month",
  theme: "Theme",
  mission_board: "Mission board",
  test_rewards: "Test pass",
  "name.en": "Name (English)",
  "name.ar": "Name (Arabic)",
  "prices.premium_rg": "Premium unlock (RG)",
  "prices.catch_up.one_rg": "Catch-up · 1 tier (RG)",
  "prices.catch_up.five_rg": "Catch-up · 5 tiers (RG)",
  "prices.catch_up.per_tier_rg": "Complete remaining · per tier (RG)",
  "prices.catch_up.cap_rg": "Complete remaining · cap (RG)",
  "prices.premium_plus.rg": "Premium Plus (RG)",
  "prices.premium_plus.tiers": "Premium Plus tiers",
};
const CHAPTER_FIELD: Record<string, string> = {
  "name.en": "name (English)",
  "name.ar": "name (Arabic)",
  from: "starts at tier",
  to: "ends at tier",
};
const fieldLabel = (path: string) => {
  if (FIELD_LABEL[path]) return FIELD_LABEL[path];
  const ch = /^chapters\[(\d+)\]\.(.+)$/.exec(path);
  if (ch) return `Chapter ${Number(ch[1]) + 1} ${CHAPTER_FIELD[ch[2]] ?? ch[2].replace(/[._]/g, " ")}`;
  return path.replace(/\[(\d+)\]/g, (_, i) => ` ${Number(i) + 1}`).replace(/[._]/g, " ");
};
/** A row that says nothing (field absent before, empty now). */
const emptyChange = (c: { before: string; after: string }) =>
  c.before === "(none)" && ["null", '""', "[]", "{}"].includes(c.after);

/** QA-012: one line per repeated tier problem ("the Premium item is required on 30 tiers", T1–T30 inside). */
const tierRanges = (tiers: number[]) => {
  const out: string[] = [];
  const t = [...tiers].sort((a, b) => a - b);
  for (let i = 0; i < t.length; ) {
    let j = i;
    while (j + 1 < t.length && t[j + 1] === t[j] + 1) j++;
    out.push(i === j ? `T${t[i]}` : `T${t[i]}–T${t[j]}`);
    i = j + 1;
  }
  return out.join(", ");
};
const groupProblems = (problems: string[]) => {
  const byText = new Map<string, number[]>();
  const rest: string[] = [];
  for (const text of problems) {
    const m = /^Tier (\d+): (.+)$/.exec(text);
    if (!m) rest.push(text);
    else byText.set(m[2], [...(byText.get(m[2]) ?? []), Number(m[1])]);
  }
  const grouped = [...byText].map(([text, tiers]) => ({
    text:
      tiers.length === 1
        ? `Tier ${tiers[0]}: ${text}`
        : `${text[0].toUpperCase()}${text.slice(1).replace(/\.$/, "")} on ${tiers.length} tiers`,
    detail: tiers.length > 1 ? tierRanges(tiers) : undefined,
  }));
  return [...grouped, ...rest.map((text) => ({ text, detail: undefined as string | undefined }))];
};

const Kv = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex justify-between gap-4 text-sm py-0.5">
    <span className="text-slate-600">{label}</span>
    <b className="text-right">{children}</b>
  </div>
);

/** One tier slot: the item id box, then the catalog name and rarity under it (a placeholder: its own name, art pending). */
const ItemCell = ({
  code,
  blankLabel,
  disabled,
  data,
  also,
  ph,
  onChange,
}: {
  code: string | null;
  blankLabel?: string;
  disabled: boolean;
  data: Data;
  /** Other slots of this pass that hold the same item (a Rule 14 problem). */
  also?: string[];
  /** The pass's placeholder entry for this id (BF30), if it is one. */
  ph?: BpPlaceholder;
  onChange: (next: string) => void;
}) => {
  const item = ph
    ? { name: ph.name, rarity: ph.rarity ?? (ph.stand_in ? data.catalog.get(ph.stand_in)?.rarity : null) ?? null }
    : code
      ? data.catalog.get(code)
      : undefined;
  const unknown = !!code && data.catalogLoaded && !item;
  const twice = !!also && also.length > 0;
  return (
    <div className="flex items-center gap-3 flex-wrap">
      <TextField
        size="small"
        value={code ?? ""}
        placeholder={blankLabel}
        disabled={disabled}
        error={unknown || twice}
        sx={{ width: 120 }}
        slotProps={{ htmlInput: { maxLength: 21, "aria-label": blankLabel ?? "Item id" } }}
        onChange={(event) => onChange(event.target.value.toUpperCase().trim())}
      />
      {item ? (
        <span className="text-sm">
          {item.name}{" "}
          <span style={{ color: RARITY_COLOR[item.rarity ?? ""] ?? "inherit" }} className="whitespace-nowrap">
            {rarityLabel(item.rarity)}
          </span>
          {ph && (
            <span className="text-slate-500 whitespace-nowrap">
              {" "}
              · art pending{ph.stand_in ? ` (stand-in ${ph.stand_in})` : ""}
            </span>
          )}
        </span>
      ) : unknown ? (
        <span className="text-sm text-red-700">Not in the catalog</span>
      ) : !code && blankLabel === "Blank" ? (
        <span className="text-sm text-slate-400">Blank</span>
      ) : null}
      {twice && <span className="text-sm text-red-700">Also at {also.join(", ")}</span>}
    </div>
  );
};

const PassEditor = ({ data, initial, isNew }: { data: Data; initial: BpPass; isNew: boolean }) => {
  const navigate = useNavigate();
  const { working, active, seasons, catalog, canEdit, canApprove, serverNow } = data;
  const cfg = working!;
  // BF30: a pass stored with the removed 10-tier pack drops it on open (the game refuses `ten_rg`).
  const [pass, setPass] = useState<BpPass>(() => {
    const p = structuredClone(initial);
    return { ...p, prices: bf30Prices(p.prices) };
  });
  const [chapter, setChapter] = useState(0);
  const [reason, setReason] = useState("");
  // BF68 item 4: a number box the user emptied keeps no value, so Save stays off.
  const [numberEmpty, setNumberEmpty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [issues, setIssues] = useState<ConfigIssue[]>([]);

  const patch = (next: Partial<BpPass>) => setPass((p) => ({ ...p, ...next }));
  const setTier = (tier: number, track: "free" | "premium", code: string) =>
    setPass((p) => ({
      ...p,
      tiers: p.tiers.map((t: BpTier) =>
        t.tier === tier ? { ...t, [track]: track === "free" ? code || null : code } : t,
      ),
    }));

  const liveIds = useMemo(() => new Set(active?.passes.map((p) => p.id) ?? []), [active]);
  const livePass = active?.passes.find((p) => p.id === pass.id);
  const nextCfg = useMemo(() => withPass(cfg, pass), [cfg, pass]);
  const problems = useMemo(() => validatePass(pass, cfg, catalog, isNew), [pass, cfg, catalog, isNew]);
  const checks = useMemo(() => passChecks(pass, nextCfg, catalog), [pass, nextCfg, catalog]);
  const changed = JSON.stringify(pass) !== JSON.stringify(initial);
  const changes = useMemo(() => tierChanges(livePass, pass), [livePass, pass]);

  // Unsaved edits: the pass picker, ‹ Prev / Next ›, the sidebar and browser Back all ask first;
  // a reload or tab close gets the browser's own prompt. A saved draft opens a fresh editor, so it skips the ask.
  const saved = useRef(false);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      changed &&
      !saved.current &&
      (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search),
  );
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (window.confirm(`Leave ${pass.id || "this pass"} without saving? Your changes are lost.`)) blocker.proceed();
    else blocker.reset();
  }, [blocker, pass.id]);
  useEffect(() => {
    if (!changed) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [changed]);
  const otherChanges = useMemo(
    () => diffPayloads({ ...livePass, tiers: undefined }, { ...pass, tiers: undefined }),
    [livePass, pass],
  );
  const blockers = useMemo(() => sendBlockers(pass, checks), [pass, checks]);
  const groupedProblems = useMemo(() => groupProblems(problems), [problems]);
  const shownChanges = useMemo(() => otherChanges.filter((c) => !emptyChange(c)), [otherChanges]);
  const passOptions = useMemo<PassOption[]>(
    () =>
      cfg.passes.map((p) => {
        const st = passStatus(p, liveIds, cfg.grace_days, serverNow());
        return {
          id: p.id,
          name: p.name.en || p.id,
          month: p.month,
          group: seasonOf(p.month, seasons)?.label,
          status: { label: st.label, tone: STATUS_TONE[st.status] ?? "default" },
        };
      }),
    [cfg, liveIds, seasons, serverNow],
  );
  /** Slot → the other slots holding the same item, for the red "Also at" note. */
  const dupAt = useMemo(() => {
    const out = new Map<string, string[]>();
    for (const d of duplicateItems(pass)) {
      for (const slot of d.at) out.set(slot, d.at.filter((s) => s !== slot));
    }
    return out;
  }, [pass]);
  // A real pass (live version, or as loaded) switched to test rewards: claims would grant nothing.
  const wasReal = livePass ? !livePass.test_rewards : !isNew && !initial.test_rewards;
  const turnedTest = pass.test_rewards && wasReal;
  const needsApproval = active ? approvalPreview(nextCfg, active, serverNow()) : null;
  const tabs = chapterTabs(pass);
  const season = seasonOf(pass.month, seasons);
  const status = passStatus(pass, liveIds, cfg.grace_days, serverNow());
  const freeCount = pass.tiers.filter((t) => !!t.free).length;
  const premiumCount = pass.tiers.filter((t) => !!t.premium).length;
  const shown = pass.tiers.slice(chapter * BP_CHAPTER_SIZE, (chapter + 1) * BP_CHAPTER_SIZE);
  const chapterDef = pass.chapters.find((c) => c.from === tabs[chapter].from && c.to === tabs[chapter].to);
  const off = !canEdit || busy;
  /** BF30: a pass stored before the 30-tier layout (50 tiers, 10-tier chapters) is re-laid here first. */
  const oldLayout = needsRelay(pass);
  const relay = oldLayout ? relayTo30(pass) : null;
  const tenPackElsewhere = passesWithTenPack(cfg, pass.id);
  const setChapterName = (name: BpChapter["name"]) =>
    patch({ chapters: pass.chapters.map((c) => (c === chapterDef ? { ...c, name } : c)) });

  const save = async (send: boolean) => {
    setBusy(true);
    setIssues([]);
    try {
      const res = await createGameConfigDraft(BATTLE_PASSES_KEY, nextCfg, reason.trim(), data.detail?.active.version);
      const { version, approvalRequired } = res.data.data;
      saved.current = true;
      toast.success(
        send && approvalRequired
          ? `Draft v${version} sent: ${ROLE_LABEL.lead} must approve it (${approvalRequired})`
          : approvalRequired
            ? `Draft v${version} saved; it needs LEAD approval (${approvalRequired})`
            : `Draft v${version} saved. Make it live from Battle Passes`,
      );
      await data.reload();
      if (send) navigate("/battle-passes");
      else if (isNew) navigate(`/battle-passes/edit?id=${encodeURIComponent(pass.id)}`, { replace: true });
    } catch (error) {
      const body = (error as { response?: { data?: { issues?: unknown } } })?.response?.data;
      setIssues(Array.isArray(body?.issues) ? (body.issues as ConfigIssue[]) : []);
      if (httpStatus(error) !== 401) toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  const title = pass.name.en || pass.id || "New pass";

  return (
    <EmptyNumbersProvider onChange={setNumberEmpty}>
      <div className="flex-1 flex flex-col p-6 gap-4">
      {/* QA-008: the title and Save / Send stay on screen while the one-column page scrolls. */}
      <div
        className="p-4 rounded-sm flex flex-wrap justify-between gap-3 sticky top-0 z-10"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)", background: "var(--bg-night)" }}
      >
        <div>
          <Link to="/battle-passes" className="text-sm text-slate-500 hover:underline">
            Live ops · Battle Passes
          </Link>
          <p className="text-xl font-bold">{title}</p>
          <p className="text-sm text-slate-600">
            {pass.theme || "Theme not set"}
            {season ? ` · ${season.label}, pass ${season.passNo} of ${season.passes}` : ""}
            {pass.month ? ` · ${monthLabel(pass.month)}` : ""}.
          </p>
        </div>
        <div className="flex gap-2 items-start">
          <Button variant="outlined" disabled={off || !changed || problems.length > 0 || numberEmpty} onClick={() => void save(false)}>
            Save draft
          </Button>
          <Button
            variant="contained"
            disabled={off || !changed || problems.length > 0 || blockers.length > 0 || numberEmpty}
            onClick={() => void save(true)}
          >
            Send for approval
          </Button>
        </div>
      </div>

      {!canEdit && <Alert severity="info">Your role can view the passes but not change them.</Alert>}
      {relay && (
        <Alert
          severity="warning"
          action={
            canEdit && (
              <Button color="inherit" size="small" disabled={off} onClick={() => setPass(relay.pass)}>
                Re-lay to {BP_TIERS} tiers
              </Button>
            )
          }
        >
          <p className="font-semibold">
            {pass.id || "This pass"} is laid out from before BF30 ({pass.tiers.length} tiers
            {relay.droppedChapters ? `, ${relay.droppedChapters} chapter name(s) on the old 10-tier ranges` : ""}).
          </p>
          <p>
            A pass now has {BP_TIERS} tiers in {BP_CHAPTERS} chapters of {BP_CHAPTER_SIZE}, and the game refuses
            anything else. Re-lay keeps tiers 1–{BP_TIERS}
            {relay.cut.length ? ` and removes the ${relay.cut.length} item(s) on the tiers after it (${relay.cut.slice(0, 8).join(", ")}${relay.cut.length > 8 ? ", …" : ""})` : ""}
            {relay.droppedChapters ? "; chapter names that don't fit 1–6 … 25–30 are cleared" : ""}. Check the
            tiers and the Checks panel before you save.
          </p>
        </Alert>
      )}
      {tenPackElsewhere.length > 0 && (
        <Alert severity="info">
          {tenPackElsewhere.join(", ")} still {tenPackElsewhere.length === 1 ? "has" : "have"} the removed 10-tier
          catch-up pack. It is dropped from {tenPackElsewhere.length === 1 ? "that pass" : "those passes"} when you
          save, because the game refuses it (BF30).
        </Alert>
      )}
      {data.draft && (
        <PassDraftBar
          draft={data.draft.row}
          canEdit={canEdit}
          canApprove={canApprove}
          baseVersion={data.detail?.active.version}
          onDone={() => void data.reload()}
        />
      )}
      {blockers.length > 0 && (
        <Alert severity="warning">
          <p className="font-semibold">Send for approval is blocked until these GDD checks pass:</p>
          <ul className="list-disc pl-5">
            {blockers.map((b) => (
              <li key={b.text}>{b.text}</li>
            ))}
          </ul>
          <p>Save draft still works.</p>
        </Alert>
      )}
      {turnedTest ? (
        <Alert severity="error">
          <p className="font-semibold">{pass.id} is a real pass and you are turning it into a test pass.</p>
          <p>
            From {monthLabel(pass.month)}, players who reach a tier get no item, and players who buy Premium (
            {pass.prices.premium_rg.toLocaleString("en-US")} RG) or catch-up tiers get no rewards for them. Test
            passes also skip the GDD checks above. DriftGame does not ask for LEAD approval for this unless the
            pass is already live, so check with {ROLE_LABEL.lead} first.
          </p>
        </Alert>
      ) : (
        pass.test_rewards && (
          <Alert severity="info">
            Test pass: tiers show placeholder rewards and a claim grants no item. The GDD checks only warn.
          </Alert>
        )
      )}
      {!data.catalogLoaded && (
        <Alert severity="warning">
          The item catalog did not load, so item names and rarity are not shown and the content checks are
          incomplete. DriftGame still checks every item when you save.
        </Alert>
      )}
      {issues.length > 0 && (
        <Alert severity="error">
          <p className="font-semibold">The game would reject this:</p>
          <ul className="list-disc pl-5">
            {issues.map((issue, index) => (
              <li key={`${issue.path}-${index}`}>
                <span className="font-mono">{issue.path || "(whole setting)"}</span>: {issue.message}
              </li>
            ))}
          </ul>
        </Alert>
      )}

      <PassPicker
        options={passOptions}
        value={isNew ? null : pass.id}
        onChange={(id) => navigate(`/battle-passes/edit?id=${encodeURIComponent(id)}`)}
        allHref="/battle-passes"
        extra={isNew ? <Chip size="small" color="primary" label="New pass" /> : undefined}
      />

      {/* QA-008 / QA-012: one column, Basics → Tiers → Prices → Checks → Review change. */}
      <div className="flex flex-col gap-4 min-w-0">
        <div className="flex flex-col gap-4 min-w-0">

          <Paper className="p-4 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <p className="font-semibold">Basics</p>
              <Chip
                size="small"
                label={status.label}
                color={
                  status.status === "live"
                    ? "success"
                    : status.status === "scheduled"
                      ? "info"
                      : status.status === "grace"
                        ? "warning"
                        : "default"
                }
              />
            </div>
            <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(260px, 100%), 1fr))" }}>
              <TextField
                size="small"
                label="Pass ID"
                value={pass.id}
                disabled={!isNew || off}
                onChange={(event) => patch({ id: event.target.value.toUpperCase() })}
                helperText={isNew ? "Permanent once saved (like BP3)." : "Permanent."}
                slotProps={{ htmlInput: { maxLength: 16 }, inputLabel: { shrink: true } }}
              />
              <TextField
                size="small"
                label="Name · English"
                value={pass.name.en}
                disabled={off}
                helperText={`${pass.name.en.length}/60`}
                onChange={(event) => patch({ name: { ...pass.name, en: event.target.value } })}
                slotProps={{ htmlInput: { maxLength: 60 } }}
              />
              <ArabicField
                label="Name"
                value={pass.name.ar}
                english={pass.name.en}
                disabled={off}
                maxLength={60}
                onChange={(ar) => patch({ name: { ...pass.name, ar } })}
              />
              <TextField
                size="small"
                label="Season"
                value={season ? `${season.label}` : "Not in the Season calendar"}
                disabled
                helperText="From the Season calendar (ADM-41), by the pass month."
              />
              <TextField
                size="small"
                type="month"
                label="Month"
                value={pass.month}
                disabled={off}
                onChange={(event) => patch({ month: event.target.value })}
                helperText="1st 00:00 → month end, server clock (Asia/Riyadh)."
                slotProps={{ inputLabel: { shrink: true } }}
              />
              <TextField
                size="small"
                label="Grace week ends"
                value={
                  pass.month
                    ? `Month end + ${cfg.grace_days} days · last day ${graceEndsLabel(pass.month, cfg.grace_days)}`
                    : "—"
                }
                disabled
                helperText="Read-only. Closes at 00:00 the next day (server clock)."
              />
              <TextField
                size="small"
                label="Mission board"
                value={pass.mission_board}
                disabled={off}
                onChange={(event) => patch({ mission_board: event.target.value.toUpperCase() })}
                helperText="The Mission boards pass (ADM-48) that pays this pass's BPXP, like BP1."
                slotProps={{ htmlInput: { maxLength: 8 } }}
              />
            </div>
            <div className="flex flex-col gap-1">
              <p className="text-sm font-semibold">Theme</p>
              <TextField
                select
                size="small"
                label="Theme key"
                value={pass.theme}
                disabled={off}
                onChange={(event) => patch({ theme: event.target.value })}
                helperText="A theme the Unity client ships. The client maps the key to its design-system theme."
                sx={{ maxWidth: 320 }}
              >
                {[...SHIPPED_THEMES, ...(SHIPPED_THEMES.some((t) => t === pass.theme) || !pass.theme ? [] : [pass.theme])].map(
                  (theme) => (
                    <MenuItem key={theme} value={theme}>
                      {theme}
                      {SHIPPED_THEMES.some((t) => t === theme) ? "" : " (not shipped)"}
                    </MenuItem>
                  ),
                )}
              </TextField>
            </div>
            <Toggle
              label="Test pass: tiers show placeholder rewards and a claim grants no item"
              checked={pass.test_rewards}
              disabled={off}
              onChange={(test_rewards) => patch({ test_rewards })}
            />
          </Paper>

          <Paper className="p-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">
                Tiers · {BP_TIERS} × {cfg.tier_bpxp} BPXP
              </p>
              <span className="text-sm text-slate-500">
                Free {freeCount} · blank {BP_TIERS - freeCount} · Premium {premiumCount}
              </span>
            </div>
            {/* QA-008: chapters in one row; it scrolls sideways if it does not fit. */}
            <div className="flex flex-nowrap gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Chapter">
              {tabs.map((tab, i) => (
                <Button
                  key={tab.from}
                  size="small"
                  role="tab"
                  aria-selected={i === chapter}
                  variant={i === chapter ? "contained" : "outlined"}
                  onClick={() => setChapter(i)}
                  style={{ flexShrink: 0, whiteSpace: "nowrap" }}
                >
                  {tab.from}–{tab.to}
                  {tab.name ? ` · ${tab.name}` : ""}
                </Button>
              ))}
            </div>
            {chapterDef ? (
              <div className="flex flex-wrap items-start gap-3">
                <TextField
                  size="small"
                  label={`Chapter ${chapter + 1} name · English`}
                  value={chapterDef.name.en}
                  disabled={off}
                  sx={{ width: 300 }}
                  helperText={`${chapterDef.name.en.length}/40`}
                  slotProps={{ htmlInput: { maxLength: 40 } }}
                  onChange={(event) => setChapterName({ ...chapterDef.name, en: event.target.value })}
                />
                <div style={{ width: 300 }}>
                  <ArabicField
                    label={`Chapter ${chapter + 1} name`}
                    value={chapterDef.name.ar}
                    english={chapterDef.name.en}
                    disabled={off}
                    maxLength={40}
                    onChange={(ar) => setChapterName({ ...chapterDef.name, ar })}
                  />
                </div>
                <Button
                  size="small"
                  color="error"
                  disabled={off}
                  onClick={() => patch({ chapters: pass.chapters.filter((c) => c !== chapterDef) })}
                >
                  Remove chapter name
                </Button>
              </div>
            ) : (
              <div>
                <Button
                  size="small"
                  variant="outlined"
                  disabled={off || pass.chapters.length >= MAX_CHAPTERS}
                  onClick={() =>
                    patch({
                      chapters: [
                        ...pass.chapters,
                        { name: blankText(), from: tabs[chapter].from, to: tabs[chapter].to },
                      ].sort((a, b) => a.from - b.from),
                    })
                  }
                >
                  Add a name for tiers {tabs[chapter].from}–{tabs[chapter].to}
                </Button>
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-sm" aria-label="Tiers">
                <thead>
                  <tr className="text-left text-slate-500">
                    <th className="py-1 pr-4">Tier</th>
                    <th className="py-1 pr-4">BPXP</th>
                    <th className="py-1 pr-4">Free item</th>
                    <th className="py-1">Premium item</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((t) => (
                    <tr key={t.tier} className="border-t border-slate-100 align-middle">
                      <td className="py-1.5 pr-4 font-semibold">{t.tier}</td>
                      <td className="py-1.5 pr-4 text-slate-500 whitespace-nowrap">
                        {(t.tier * cfg.tier_bpxp).toLocaleString("en-US")}
                      </td>
                      <td className="py-1.5 pr-4">
                        <ItemCell
                          code={t.free}
                          blankLabel="Blank"
                          disabled={off}
                          data={data}
                          also={dupAt.get(`T${t.tier} free`)}
                          ph={placeholderOf(pass, t.free)}
                          onChange={(code) => setTier(t.tier, "free", code)}
                        />
                      </td>
                      <td className="py-1.5">
                        <ItemCell
                          code={t.premium}
                          blankLabel="Item id"
                          disabled={off}
                          data={data}
                          also={dupAt.get(`T${t.tier} premium`)}
                          ph={placeholderOf(pass, t.premium)}
                          onChange={(code) => setTier(t.tier, "premium", code)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-sm text-slate-500">
              {ROLE_LABEL.lead} picks the item for each tier from the Item catalog (ADM-15); the {ROLE_LABEL.art} supplies the art. BPXP is
              cumulative and read-only.
            </p>
            <p className="text-sm text-slate-500">
              Chapter reveal: at tiers{" "}
              {Array.from({ length: BP_CHAPTERS }, (_, i) => (i + 1) * BP_CHAPTER_SIZE)
                .join(", ")
                .replace(/, (\d+)$/, " and $1")}{" "}
              the player sees "Chapter n complete" with that chapter's free + premium pair.
            </p>
          </Paper>
        </div>

        <div className="flex flex-col gap-4 min-w-0">
          <Paper className="p-4 flex flex-col gap-2">
            <p className="font-semibold">Prices · RG</p>
            <div className="flex flex-wrap gap-3">
              <NumberField
                label="Premium unlock"
                min={1}
                max={100000}
                value={pass.prices.premium_rg}
                disabled={off}
                helper=" "
                width={180}
                onChange={(v) => patch({ prices: { ...pass.prices, premium_rg: v ?? 0 } })}
              />
              <NumberField
                label="Catch-up · 1 tier"
                min={1}
                max={100000}
                value={pass.prices.catch_up.one_rg}
                disabled={off}
                helper=" "
                width={180}
                onChange={(v) =>
                  patch({ prices: { ...pass.prices, catch_up: { ...pass.prices.catch_up, one_rg: v ?? 0 } } })
                }
              />
              <NumberField
                label="Catch-up · 5 tiers"
                min={1}
                max={100000}
                value={pass.prices.catch_up.five_rg}
                disabled={off}
                helper=" "
                width={180}
                onChange={(v) =>
                  patch({ prices: { ...pass.prices, catch_up: { ...pass.prices.catch_up, five_rg: v ?? 0 } } })
                }
              />
              <NumberField
                label="Complete remaining · per tier"
                min={1}
                max={100000}
                value={pass.prices.catch_up.per_tier_rg}
                disabled={off}
                helper=" "
                width={180}
                onChange={(v) =>
                  patch({ prices: { ...pass.prices, catch_up: { ...pass.prices.catch_up, per_tier_rg: v ?? 0 } } })
                }
              />
              <NumberField
                label="Complete remaining · cap"
                min={1}
                max={1000000}
                value={pass.prices.catch_up.cap_rg}
                disabled={off}
                helper=" "
                width={180}
                onChange={(v) =>
                  patch({ prices: { ...pass.prices, catch_up: { ...pass.prices.catch_up, cap_rg: v ?? 0 } } })
                }
              />
            </div>
            <p className="font-semibold mt-2">Premium Plus</p>
            <div className="flex flex-wrap gap-3">
              <NumberField
                label="Premium Plus · RG"
                min={1}
                max={100000}
                value={plusOf(pass.prices).rg}
                disabled={off}
                helper=" "
                width={180}
                onChange={(v) =>
                  patch({ prices: { ...pass.prices, premium_plus: { ...plusOf(pass.prices), rg: v ?? 0 } } })
                }
              />
              <NumberField
                label="Premium Plus · tiers"
                min={1}
                max={BP_TIERS - 1}
                value={plusOf(pass.prices).tiers}
                disabled={off}
                helper=" "
                width={180}
                onChange={(v) =>
                  patch({ prices: { ...pass.prices, premium_plus: { ...plusOf(pass.prices), tiers: v ?? 0 } } })
                }
              />
            </div>
            <p className="text-sm font-semibold">
              Most a player can spend on one pass: {dayOneBuyout(pass.prices).toLocaleString("en-US")} RG (
              {pass.prices.premium_rg.toLocaleString("en-US")} +{" "}
              {(dayOneBuyout(pass.prices) - pass.prices.premium_rg).toLocaleString("en-US")})
            </p>
            <p className="text-sm text-slate-500">
              Premium Plus: {Math.max(0, Math.round((1 - plusOf(pass.prices).rg / plusSeparate(pass.prices)) * 100))}% off{" "}
              {plusSeparate(pass.prices).toLocaleString("en-US")} ({pass.prices.premium_rg.toLocaleString("en-US")} +{" "}
              {(plusSeparate(pass.prices) - pass.prices.premium_rg).toLocaleString("en-US")}): Premium +{" "}
              {plusOf(pass.prices).tiers} tiers at once, bought separately {plusSeparate(pass.prices).toLocaleString("en-US")} RG. Offered beside Premium while Premium is not
              owned and the Captain is at tier {BP_TIERS - plusOf(pass.prices).tiers} or below. Its{" "}
              {Math.max(0, plusExtra(pass.prices)).toLocaleString("en-US")} RG over Premium counts toward the
              catch-up cap, so it is hidden once less than that is left (catch-up does not need Premium). Fixed
              price, never discounted.
            </p>
            <p className="text-sm text-slate-500">
              No 10-tier pack. Catch-up closes once a Captain's catch-up spend on this pass reaches the cap (
              {pass.prices.catch_up.cap_rg.toLocaleString("en-US")} RG; Premium Plus's extra counts toward it): the
              remaining tiers must be earned. A pack that would cross the cap costs only what is left.
            </p>
            <p className="text-sm text-slate-500">
              Grace-week prices equal in-season prices, never discounted. No RC anywhere in the pass. Never part of
              a subscription.
            </p>
          </Paper>

          <Paper className="p-4 flex flex-col gap-2">
            <p className="font-semibold">
              Checks
              {problems.length > 0 && <span style={{ color: "#ff7868" }}> · {problems.length} to fix</span>}
            </p>
            <ul className="flex flex-col gap-1.5">
              {groupedProblems.map((p) => (
                <li key={p.text} className="text-sm flex gap-2">
                  <b style={{ color: "#ff7868" }}>×</b>
                  {p.detail ? (
                    <details>
                      <summary className="cursor-pointer">{p.text}</summary>
                      <span className="text-slate-500">{p.detail}</span>
                    </details>
                  ) : (
                    <span>{p.text}</span>
                  )}
                </li>
              ))}
              {checks.map((check) => (
                <li key={check.text} className="text-sm flex gap-2">
                  <b style={{ color: TONE_COLOR[check.tone] }} aria-hidden>
                    {TONE_ICON[check.tone]}
                  </b>
                  <span>{check.text}</span>
                </li>
              ))}
            </ul>
          </Paper>

          <Paper className="p-4 flex flex-col gap-2" sx={{ border: "1px solid", borderColor: "primary.light" }}>
            <p className="font-semibold">Review change</p>
            {!livePass ? (
              <p className="text-sm text-slate-600">
                New pass · {pass.chapters.filter((c) => c.name.en.trim()).length} of {BP_CHAPTERS} chapters named ·{" "}
                {premiumCount} of {BP_TIERS} premium items set · {freeCount} free items. Nothing live to compare with.
              </p>
            ) : changes.length === 0 && shownChanges.length === 0 ? (
              <p className="text-sm text-slate-500">No differences from the live version.</p>
            ) : (
              <ul className="flex flex-col gap-1 text-sm max-h-72 overflow-y-auto">
                {changes.slice(0, MAX_LISTED_CHANGES).map((c) => (
                  <li key={`${c.tier}-${c.track}`} className="flex justify-between gap-3">
                    <span className="text-slate-600">
                      Tier {c.tier} · {c.track === "free" ? "Free" : "Premium"}
                    </span>
                    <span className="font-mono text-xs">
                      <s className="text-red-700">{c.before ?? "Blank"}</s> → <b className="text-green-700">{c.after ?? "Blank"}</b>
                    </span>
                  </li>
                ))}
                {changes.length > MAX_LISTED_CHANGES && (
                  <li className="text-slate-500">and {changes.length - MAX_LISTED_CHANGES} more tier items</li>
                )}
                {shownChanges.map((c) => (
                  <li key={c.path} className="flex justify-between gap-3">
                    <span className="text-slate-600" title={c.path}>{fieldLabel(c.path)}</span>
                    <span className="font-mono text-xs break-all">
                      <s className="text-red-700">{c.before}</s> → <b className="text-green-700">{c.after}</b>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <TextField
              label="Reason (optional, recommended)"
              sx={{ mt: 1.5 }}
              size="small"
              multiline
              minRows={3}
              value={reason}
              disabled={off}
              onChange={(event) => setReason(event.target.value)}
              slotProps={{ htmlInput: { maxLength: 500 } }}
            />
            {needsApproval ? (
              <Alert severity="warning">Needs {ROLE_LABEL.lead} approval: {needsApproval}.</Alert>
            ) : (
              <Alert severity="info">This change needs no approval; Live Ops can make the draft live.</Alert>
            )}
            <Kv label="Applies">Next config fetch · rewards already claimed stay owned</Kv>
            <Kv label="Logged">Who, old → new, when</Kv>
            <Kv label="Tier items">{ROLE_LABEL.lead} decides</Kv>
            <Kv label="Art">{ROLE_LABEL.art}</Kv>
            <Kv label="Review">{ROLE_LABEL.design}</Kv>
            <div className="flex gap-2 pt-1">
              <Button
                variant="contained"
                disabled={off || !changed || problems.length > 0 || blockers.length > 0 || numberEmpty}
                onClick={() => void save(true)}
              >
                Send for approval
              </Button>
              <Button component={Link} to="/battle-passes" variant="outlined">
                Discard
              </Button>
            </div>
          </Paper>
        </div>
      </div>
      </div>
    </EmptyNumbersProvider>
  );
};

/**
 * ADM-40b Pass editor (DriftGame `battle_passes` key). Edits one pass and
 * saves the whole key as a draft; DriftGame validates it and asks for Bilkesh /
 * LEAD approval for prices and any live-pass change (Rules #24).
 */
const BattlePassEdit = () => {
  const [params] = useSearchParams();
  const data = useBattlePassData();
  const isNew = params.get("new") === "1";
  const id = params.get("id");

  if (!data.loaded || !data.working) return <RingLoader />;

  const found = data.working.passes.find((p) => p.id === (id ?? data.working!.passes[0]?.id));
  const initial = isNew ? blankPass(data.working, data.serverNow()) : found;
  if (!initial) return <p className="p-6">No pass {id}.</p>;

  // A new draft version or another pass starts a fresh editor.
  const key = `${isNew ? "new" : initial.id}-${data.draft?.row.version ?? data.detail?.active.version}`;
  return <PassEditor key={key} data={data} initial={initial} isNew={isNew} />;
};

export default BattlePassEdit;
