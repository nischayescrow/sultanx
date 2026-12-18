import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import toast from "react-hot-toast";
import ReasonDialog from "../../components/ui/ReasonDialog";
import ExpPage, { Issues, SectionTitle, StateChip, StubNote } from "../../features/experiments/components/ExpParts";
import {
  collisionCheck,
  emptyExperiment,
  nextExpId,
  pct,
  tierLabel,
  withExperiment,
} from "../../features/experiments/experiments.logic";
import {
  AB_BF16_HOOKS,
  AB_GRAB_FREQUENCY_RANGE,
  AB_HOOK_RULES,
  AB_KEY,
  AB_LAYER_MAX,
  AB_LAYERS,
  AB_RISK_TIERS,
  AB_SYSTEMS,
  type AbConfig,
  type AbExperiment,
  type AbLayer,
  type AbRiskTier,
  type AbQueueSwitchback,
  type AbSwitchback,
  type AbUnit,
} from "../../features/experiments/experiments.type";
import { useExperimentsData, type ExperimentsData } from "../../features/experiments/useExperimentsData";
import { saveAbSpec, type AbSpec, type AbSpecBody } from "../../features/experiments/governance";
import { variantNames } from "../../features/experiments/draft-spec";
import { fromRiyadhInput, httpStatus, toRiyadhInput } from "../../features/game-config/datetime";
import { validateGameConfig, type GameConfigValidation } from "../../features/game-config/services/game-config.service";
import { apiError } from "../../features/push-notification/push-notification.type";
import RingLoader from "../../components/common/loader/RingLoader";

type VariantForm = {
  id: string;
  control: boolean;
  weight: string;
  params: string;
  name: string;
  notes: string;
};
type Form = {
  exp_id: string;
  name: string;
  layer: AbLayer;
  unit: AbUnit;
  /** BF16: the stored geo fence as comma text (blank = every geo); a save keeps it. */
  geos: string;
  /** BF26 EX-011 switchback: comma lists + the arm of countries[0] on drops[0]. */
  swCountries: string;
  swDrops: string;
  swFirst: string;
  /** BF26 EX-005 queue switchback: first Riyadh day, number of days, Drift Duel's arm on day 1. */
  qsStart: string;
  qsDays: string;
  qsFirst: string;
  risk_tier: AbRiskTier | "";
  traffic: string;
  variants: VariantForm[];
};

const toForm = (exp: AbExperiment): Form => ({
  exp_id: exp.exp_id,
  name: exp.name,
  layer: exp.layer,
  unit: exp.unit,
  geos: (exp.geos ?? []).join(", "),
  swCountries: exp.switchback?.countries.join(", ") ?? "",
  swDrops: exp.switchback?.drops.join(", ") ?? "",
  swFirst: exp.switchback?.first ?? "",
  qsStart: exp.queue_switchback?.start ?? "",
  qsDays: exp.queue_switchback ? String(exp.queue_switchback.days) : "",
  qsFirst: exp.queue_switchback?.first ?? "",
  risk_tier: exp.risk_tier ?? "",
  traffic: String(exp.traffic_bp / 100),
  variants: exp.variants.map((v) => ({
    id: v.id,
    control: v.control,
    weight: String(v.weight_bp / 100),
    params: Object.keys(v.params).length ? JSON.stringify(v.params, null, 2) : "",
    name: "",
    notes: "",
  })),
});

/** The stored spec (§65 M2) as form text; planned dates on the Riyadh clock. */
type SpecForm = {
  if: string;
  then: string;
  because: string;
  system: string;
  primary: string;
  exposure: string;
  guardrails: string;
  rule: string;
  owner: string;
  start: string;
  end: string;
  sample: string;
};

const toSpecForm = (s: AbSpec | null): SpecForm => ({
  if: s?.hypothesis.if ?? "",
  then: s?.hypothesis.then ?? "",
  because: s?.hypothesis.because ?? "",
  system: s?.system ?? "",
  primary: s?.primary_metric_id ?? "",
  exposure: s?.exposure_event ?? "",
  guardrails: s?.guardrail_ids.join(", ") ?? "",
  rule: s?.decision_rule ?? "",
  owner: s?.owner ?? "",
  start: s?.planned_start ? toRiyadhInput(s.planned_start) : "",
  end: s?.planned_end ? toRiyadhInput(s.planned_end) : "",
  sample: s?.sample_size ? String(s.sample_size) : "",
});

/** Text fields of the spec: key, label, max length. */
const SPEC_FIELDS = [
  ["if", "If", 500],
  ["then", "Then", 500],
  ["because", "Because", 500],
  ["primary", "Primary metric (exactly one, MT-##)", 6],
  ["exposure", "Exposure point · event (EV-###)", 6],
  ["guardrails", "Guardrails (MT-##, comma separated)", 120],
  ["rule", "Decision rule", 1000],
  ["owner", "Owner", 80],
  ["sample", "Sample size per arm", 9],
] as const satisfies readonly (readonly [keyof SpecForm, string, number])[];

/** Builder panel copy (ADM-30 board). Baseline and Minimum effect wait on BigQuery metrics. */
const COPY = {
  hypothesisTag: "All three required",
  metricsTag: "primary exactly one, guardrails",
  ruleTag: "Required",
  sampleStub:
    "Baseline and minimum effect for the sample-size helper wait on BigQuery metrics; per variant and runtime follow from them.",
  submitStub:
    "Submit for review needs the hypothesis, one primary metric, the decision rule and planned dates. Saving the spec clears earlier verdicts.",
};

const MT = /^MT-\d{2,3}$/;
const EV = /^EV-\d{3}$/;

/** The spec body the game stores, plus what it would refuse. */
const fromSpecForm = (s: SpecForm, variants: VariantForm[]): { body: AbSpecBody; problems: string[] } => {
  const problems: string[] = [];
  const guardrails = s.guardrails
    .split(/[,\s]+/)
    .map((g) => g.trim().toUpperCase())
    .filter(Boolean);
  if (s.primary && !MT.test(s.primary)) problems.push("Primary metric is one MT-## id.");
  if (guardrails.some((g) => !MT.test(g))) problems.push("Guardrails are MT-## ids.");
  if (new Set(guardrails).size !== guardrails.length) problems.push("A guardrail is listed twice.");
  if (s.exposure && !EV.test(s.exposure)) problems.push("Exposure point is one EV-### event.");
  const start = s.start ? fromRiyadhInput(s.start) : "";
  const end = s.end ? fromRiyadhInput(s.end) : "";
  if (start && end && Date.parse(start) >= Date.parse(end)) problems.push("Planned start must be before the end.");
  const sample = s.sample.trim() ? Number(s.sample) : null;
  if (sample !== null && (!Number.isInteger(sample) || sample < 1)) problems.push("Sample size is a whole number.");
  return {
    problems,
    body: {
      hypothesis: {
        if: s.if.trim(),
        then: s.then.trim(),
        because: s.because.trim(),
      },
      system: s.system,
      primary_metric_id: s.primary || null,
      guardrail_ids: guardrails,
      decision_rule: s.rule.trim(),
      exposure_event: s.exposure || null,
      owner: s.owner.trim() || null,
      planned_start: start || null,
      planned_end: end || null,
      sample_size: sample,
      variants: variants.map((v) => ({
        id: v.id.trim(),
        name: v.name.trim(),
        notes: v.notes.trim(),
      })),
    },
  };
};

/** The experiment the form describes, plus what could not be read (bad numbers, bad JSON). */
const fromForm = (form: Form, state: AbExperiment["state"]): { exp: AbExperiment; problems: string[] } => {
  const problems: string[] = [];
  const bp = (text: string, label: string) => {
    const value = Math.round(Number(text) * 100);
    if (text.trim() === "" || !Number.isFinite(value) || value < 0 || value > 10_000) {
      problems.push(`${label} must be a percentage from 0 to 100.`);
      return 0;
    }
    return value;
  };
  const variants = form.variants.map((v) => {
    let params: Record<string, unknown> = {};
    if (v.params.trim()) {
      try {
        const parsed: unknown = JSON.parse(v.params);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) params = parsed as Record<string, unknown>;
        else problems.push(`Params of ${v.id || "a variant"} must be a JSON object.`);
      } catch {
        problems.push(`Params of ${v.id || "a variant"} are not valid JSON.`);
      }
    }
    return {
      id: v.id.trim(),
      control: v.control,
      weight_bp: bp(v.weight, `Weight of ${v.id || "a variant"}`),
      params,
    };
  });
  const geos = form.geos
    .split(",")
    .map((g) => g.trim().toUpperCase())
    .filter(Boolean);
  if (geos.some((g) => !/^[A-Z]{2}$/.test(g))) problems.push("Geo fence is a comma list of 2-letter country codes (e.g. EG, MA).");
  const list = (text: string) =>
    text
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
  let switchback: AbSwitchback | null = null;
  if (form.unit === "country_drop") {
    switchback = { countries: list(form.swCountries).map((c) => c.toUpperCase()), drops: list(form.swDrops), first: form.swFirst.trim() };
    if (switchback.countries.length !== 2) problems.push("A switchback names exactly two countries (e.g. EG, MA).");
    else if (switchback.countries.some((c) => !/^[A-Z]{2}$/.test(c))) problems.push("Switchback countries are 2-letter codes (e.g. EG, MA).");
    else if (switchback.countries[0] === switchback.countries[1]) problems.push("A switchback names two different countries.");
    if (switchback.drops.length === 0) problems.push("A switchback lists its drops (e.g. DROP-02, DROP-03).");
    if (switchback.drops.length > 12) problems.push("A switchback lists at most 12 drops.");
    if (switchback.drops.some((d) => !/^DROP-\d{2,3}$/.test(d))) problems.push("Switchback drops are ids like DROP-02.");
    if (new Set(switchback.drops).size !== switchback.drops.length) problems.push("A switchback lists each drop once.");
    if (variants.length !== 2) problems.push("A switchback has exactly two arms.");
    if (!variants.some((v) => v.id === switchback?.first)) problems.push("Switchback first arm must be one of the variant ids.");
    if (geos.length) problems.push("A switchback names its countries in the plan, not a geo fence.");
  }
  let queueSwitchback: AbQueueSwitchback | null = null;
  if (form.unit === "queue") {
    queueSwitchback = { start: form.qsStart.trim(), days: Number(form.qsDays), first: form.qsFirst.trim() };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(queueSwitchback.start) || Number.isNaN(Date.parse(`${queueSwitchback.start}T00:00:00Z`))) {
      problems.push("Queue switchback start is a day, YYYY-MM-DD (e.g. 2027-01-23).");
    }
    if (!Number.isInteger(queueSwitchback.days) || queueSwitchback.days < 1 || queueSwitchback.days > 31) {
      problems.push("Queue switchback days is a whole number from 1 to 31.");
    }
    if (variants.length !== 2) problems.push("A switchback has exactly two arms.");
    if (!variants.some((v) => v.id === queueSwitchback?.first)) problems.push("Queue switchback first arm must be one of the variant ids.");
  }
  // BF26 EX-005 (Maulik §90 "Ranked queues, EG + MA"): the queue test is fenced to EG and MA (the server refuses others).
  // A draft may still be unfenced (the game asks for the fence from review on).
  const id = form.exp_id.trim();
  if (id === "EX-005") {
    const outside = geos.filter((g) => g !== "EG" && g !== "MA");
    if (outside.length) problems.push(`EX-005 runs in EG and MA only (not ${outside.join(", ")}).`);
    if (!geos.length && state !== "draft") problems.push("EX-005 needs its geo fence (EG, MA) before review.");
  }
  // BF26 hooks: the unit and the params the hook reads (DriftGame refuses anything else).
  const hook = AB_HOOK_RULES[id];
  if (hook) {
    if (form.unit !== hook.unit) problems.push(`${id} is randomised by ${hook.unit}.`);
    variants.forEach((v) => {
      const extra = Object.keys(v.params).filter((p) => !hook.params.includes(p));
      if (extra.length) problems.push(`${id}'s hook reads only ${hook.params.join(", ")} (${v.id || "a variant"} sets ${extra.join(", ")}).`);
    });
  }
  // BF16 hooks: a user-unit test on its layer; non-control arms set the one param (required from review on).
  const bf16 = AB_BF16_HOOKS[id];
  if (bf16) {
    if (form.unit !== "user" || form.layer !== bf16.layer) problems.push(`${id} is a user-unit ${bf16.layer} test.`);
    variants.forEach((v) => {
      if (v.control) return;
      if (Object.keys(v.params).some((p) => p !== bf16.param)) problems.push(`${id}: ${v.id || "a variant"} sets ${bf16.param} only.`);
      else if (state !== "draft" && !(bf16.param in v.params)) problems.push(`${id}: ${v.id || "a variant"} must set ${bf16.param} before review.`);
    });
  }
  // No other test may set a BF16 hook's param (only that test's hook reads it).
  for (const [other, h] of Object.entries(AB_BF16_HOOKS)) {
    if (other !== id && variants.some((v) => h.param in v.params)) problems.push(`${h.param} is read for ${other} only.`);
  }
  if (id === "EX-017") {
    const { min, max } = AB_GRAB_FREQUENCY_RANGE;
    variants.forEach((v) => {
      const f = v.params["club_car_grab.grab_slot_frequency"];
      if (f !== undefined && (typeof f !== "number" || !Number.isInteger(f) || f < min || f > max)) {
        problems.push(`EX-017 grab_slot_frequency is a whole number ${min}–${max} (${v.id || "a variant"}).`);
      }
    });
  }
  return {
    problems,
    exp: {
      exp_id: form.exp_id.trim(),
      name: form.name.trim(),
      layer: form.layer,
      unit: form.unit,
      geos: geos.length ? geos : null,
      switchback,
      queue_switchback: queueSwitchback,
      state,
      risk_tier: form.risk_tier || null,
      traffic_bp: bp(form.traffic, "Traffic"),
      variants,
    },
  };
};

type Pending = "spec" | "draft" | "review" | null;

const Editor = ({
  data,
  ab,
  existing,
  expId,
  spec,
}: {
  data: ExperimentsData;
  ab: AbConfig;
  existing?: AbExperiment;
  expId: string;
  spec: {
    stored: AbSpec | null;
    names: Record<string, { name: string; notes: string }>;
  };
}) => {
  const [form, setForm] = useState<Form>(() => {
    const f = toForm(existing ?? emptyExperiment(expId));
    return {
      ...f,
      variants: f.variants.map((v) => ({ ...v, ...spec.names[v.id] })),
    };
  });
  const [specForm, setSpecForm] = useState<SpecForm>(() => toSpecForm(spec.stored));
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [server, setServer] = useState<GameConfigValidation | null>(null);
  // A13 system picker: stored with the spec (§65 M2); it suggests the tier.
  const system = specForm.system;
  const suggested = AB_SYSTEMS.find((x) => x.name === system)?.tier ?? null;
  const navigate = useNavigate();

  // §65 M1: `ab_roles` create for a new test, edit for one already in the registry.
  const allowed = existing ? data.canEdit : data.canCreate;
  const editable = allowed && (!existing || ["draft", "review", "approved"].includes(existing.state));
  // The game fixes the spec once a test is approved (planned dates shift in the Calendar).
  const specEditable = allowed && (!existing || ["draft", "review"].includes(existing.state));
  const { exp, problems } = useMemo(() => fromForm(form, existing?.state ?? "draft"), [form, existing]);
  const specOut = useMemo(() => fromSpecForm(specForm, form.variants), [specForm, form.variants]);
  const setSpec = <K extends keyof SpecForm>(key: K, value: SpecForm[K]) =>
    setSpecForm((s) => ({ ...s, [key]: value }));
  const issues = useMemo(() => collisionCheck(exp, ab.experiments), [exp, ab.experiments]);
  const idTaken = !existing && ab.experiments.some((e) => e.exp_id === exp.exp_id);
  const idOk = /^EX-\d{3}$/.test(exp.exp_id) && !idTaken;
  const specOk = !specEditable || specOut.problems.length === 0;
  const ready = editable && idOk && exp.name.length > 0 && problems.length === 0 && specOk;
  /** What only blocks review (the game asks for these from review on, e.g. EX-005's fence, a BF16 arm's param). */
  const reviewOnly = useMemo(
    () => fromForm(form, "review").problems.filter((p) => !problems.includes(p)),
    [form, problems],
  );

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setServer(null);
  };
  const setVariant = (i: number, patch: Partial<VariantForm>) => {
    setForm((f) => ({
      ...f,
      variants: f.variants.map((v, k) => (k === i ? { ...v, ...patch } : v)),
    }));
    setServer(null);
  };
  const setControl = (i: number) =>
    setForm((f) => ({
      ...f,
      variants: f.variants.map((v, k) => ({ ...v, control: k === i })),
    }));
  const addVariant = () =>
    setForm((f) => ({
      ...f,
      variants: [
        ...f.variants,
        {
          id: String.fromCharCode(65 + f.variants.length),
          control: false,
          weight: "0",
          params: "",
          name: "",
          notes: "",
        },
      ],
    }));
  const removeVariant = (i: number) => setForm((f) => ({ ...f, variants: f.variants.filter((_, k) => k !== i) }));

  const validate = async () => {
    setChecking(true);
    try {
      const res = await validateGameConfig(AB_KEY, withExperiment(ab, exp));
      const body = res.data.data;
      setServer("valid" in body ? body : body.data);
    } catch (error) {
      setServer(null);
      if (httpStatus(error) !== 401) toast.error(apiError(error));
    } finally {
      setChecking(false);
    }
  };

  /** The spec first (the game checks it when the test moves to review), then the registry draft. */
  const save = async (reason: string) => {
    if (!pending) return;
    setBusy(true);
    if (specEditable) {
      try {
        await saveAbSpec(exp.exp_id, { ...specOut.body, reason });
      } catch (error) {
        setBusy(false);
        if (httpStatus(error) !== 401) toast.error(apiError(error));
        return;
      }
    }
    if (pending === "spec") {
      toast.success(`Spec saved for ${exp.exp_id}; earlier verdicts are cleared`);
      setPending(null);
      setBusy(false);
      await data.reloadGov();
      return;
    }
    const next = { ...exp, state: pending };
    const ok = await data.saveDraft(withExperiment(ab, next), reason);
    setBusy(false);
    if (ok) {
      setPending(null);
      if (!existing) navigate(`/experiments/builder?id=${next.exp_id}`, { replace: true });
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {existing && <StateChip state={existing.state} />}
        <span className="flex-1" />
        <Button
          variant="outlined"
          disabled={!specEditable || !specOk || !/^EX-\d{3}$/.test(exp.exp_id)}
          onClick={() => setPending("spec")}
        >
          Save spec
        </Button>
        <Button variant="outlined" disabled={!ready} onClick={() => setPending("draft")}>
          Save draft
        </Button>
        <Button variant="outlined" disabled={checking || problems.length > 0} onClick={() => void validate()}>
          Collision check
        </Button>
        <Button variant="contained" disabled={!ready || reviewOnly.length > 0} onClick={() => setPending("review")}>
          Submit for review
        </Button>
      </div>
      {existing && !editable && allowed && (
        <Alert severity="info">
          {existing.exp_id} is {existing.state}; only draft, review and approved tests can be edited here. Use Live
          monitor or Rollout to change a running test.
        </Alert>
      )}

      <Paper className="p-4 flex flex-col gap-3">
        <SectionTitle>Hypothesis · {COPY.hypothesisTag}</SectionTitle>
        <div className="grid gap-3 md:grid-cols-3">
          {SPEC_FIELDS.filter(([key]) => ["if", "then", "because"].includes(key)).map(([key, label, max]) => (
            <TextField
              key={key}
              label={label}
              size="small"
              value={specForm[key]}
              disabled={!specEditable}
              multiline={max >= 500}
              onChange={(event) =>
                setSpec(
                  key,
                  key === "primary" || key === "exposure" ? event.target.value.toUpperCase() : event.target.value,
                )
              }
              slotProps={{ htmlInput: { maxLength: max } }}
            />
          ))}
        </div>
      </Paper>

      <Paper className="p-4 flex flex-col gap-3">
        <SectionTitle>Metrics · {COPY.metricsTag}</SectionTitle>
        <div className="grid gap-3 md:grid-cols-3">
          {SPEC_FIELDS.filter(([key]) => ["primary", "guardrails", "exposure"].includes(key)).map(([key, label, max]) => (
            <TextField
              key={key}
              label={label}
              size="small"
              value={specForm[key]}
              disabled={!specEditable}
              multiline={max >= 500}
              onChange={(event) =>
                setSpec(
                  key,
                  key === "primary" || key === "exposure" ? event.target.value.toUpperCase() : event.target.value,
                )
              }
              slotProps={{ htmlInput: { maxLength: max } }}
            />
          ))}
        </div>
      </Paper>

      <Paper className="p-4 flex flex-col gap-4 overflow-x-auto">
        <SectionTitle>Design</SectionTitle>
        <div className="grid gap-4 md:grid-cols-3">
          <TextField
            label="Experiment ID"
            size="small"
            value={form.exp_id}
            disabled={!editable || !!existing}
            onChange={(event) => set("exp_id", event.target.value.toUpperCase())}
            error={!!form.exp_id && !idOk}
            helperText={idTaken ? "Already in the registry" : "EX-###"}
          />
          <TextField
            label="Name"
            size="small"
            className="md:col-span-2"
            value={form.name}
            disabled={!editable}
            onChange={(event) => set("name", event.target.value)}
            slotProps={{ htmlInput: { maxLength: 120 } }}
          />
          <TextField
            select
            label="System · from the GDD"
            size="small"
            value={system}
            disabled={!specEditable}
            onChange={(event) => setSpec("system", event.target.value)}
            helperText="Suggests the risk tier; stored with the spec"
          >
            <MenuItem value="">Not set</MenuItem>
            {AB_SYSTEMS.map((x) => (
              <MenuItem key={x.name} value={x.name}>
                {x.name}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="Layer"
            size="small"
            value={form.layer}
            disabled={!editable}
            onChange={(event) => set("layer", event.target.value as AbLayer)}
          >
            {AB_LAYERS.map((l) => (
              <MenuItem key={l} value={l}>
                {l}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="Unit"
            size="small"
            value={form.unit}
            disabled={!editable}
            onChange={(event) => set("unit", event.target.value as AbUnit)}
            helperText="Room-day for Car Grab, mode queue × day for MMR band, country × drop for the drop hour, else user"
          >
            <MenuItem value="user">User</MenuItem>
            <MenuItem value="room">Room</MenuItem>
            <MenuItem value="queue">Mode queue × day (switchback)</MenuItem>
            <MenuItem value="country_drop">Country × drop (switchback)</MenuItem>
          </TextField>
          {form.unit === "country_drop" && (
            <>
              <TextField
                label="Switchback countries"
                size="small"
                value={form.swCountries}
                disabled={!editable}
                onChange={(event) => set("swCountries", event.target.value)}
                helperText="Two ISO codes; they take opposite arms each drop"
              />
              <TextField
                label="Switchback drops"
                size="small"
                value={form.swDrops}
                disabled={!editable}
                onChange={(event) => set("swDrops", event.target.value)}
                helperText="Drop ids in order; the arms swap every drop"
              />
              <TextField
                label="First arm"
                size="small"
                value={form.swFirst}
                disabled={!editable}
                onChange={(event) => set("swFirst", event.target.value)}
                helperText="The first country's arm on the first drop"
              />
            </>
          )}
          {form.unit === "queue" && (
            <>
              <TextField
                label="Switchback start day"
                size="small"
                value={form.qsStart}
                disabled={!editable}
                onChange={(event) => set("qsStart", event.target.value)}
                helperText="Day 1 (Riyadh), YYYY-MM-DD, e.g. 2027-01-23"
              />
              <TextField
                label="Switchback days"
                size="small"
                value={form.qsDays}
                disabled={!editable}
                onChange={(event) => set("qsDays", event.target.value)}
                helperText="Days in the test, e.g. 9 (23–31 Jan)"
              />
              <TextField
                label="First arm"
                size="small"
                value={form.qsFirst}
                disabled={!editable}
                onChange={(event) => set("qsFirst", event.target.value)}
                helperText="Drift Duel's arm on day 1; Elimination takes the other, and they swap daily"
              />
            </>
          )}
          <TextField
            label="Geo fence"
            size="small"
            value={form.geos}
            disabled={!editable}
            onChange={(event) => set("geos", event.target.value)}
            helperText="Country codes, e.g. EG, MA (EX-013, EX-005); blank = every geo"
          />
          <TextField
            select
            label="Risk tier"
            size="small"
            value={form.risk_tier}
            disabled={!editable}
            onChange={(event) => set("risk_tier", event.target.value as AbRiskTier | "")}
            helperText={
              suggested
                ? `${tierLabel(suggested)} · auto-suggested (${system})${form.risk_tier && form.risk_tier !== suggested ? " · differs" : ""}`
                : "Pick a system to get a suggestion"
            }
          >
            <MenuItem value="">{tierLabel(null)}</MenuItem>
            {AB_RISK_TIERS.map((t) => (
              <MenuItem key={t} value={t}>
                {tierLabel(t)}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label="Traffic (%)"
            size="small"
            type="number"
            value={form.traffic}
            disabled={!editable}
            onChange={(event) => set("traffic", event.target.value)}
            error={exp.traffic_bp > AB_LAYER_MAX[form.layer]}
            helperText={`${form.layer} allows up to ${pct(AB_LAYER_MAX[form.layer])} per test · ${form.risk_tier === "high" ? "ramp 5 → 20 → 40%" : "ramp 1 → 10 → 50 → 100%"}`}
            slotProps={{ htmlInput: { min: 0, max: 100, step: 0.01 } }}
          />
        </div>
        <p className="text-sm text-slate-600">
          Split (read-only, from the variants below): {form.variants.map((v) => `${v.id || "?"} ${v.weight || "?"}%`).join(" · ")}.
          Traffic ramp: {form.risk_tier === "high" ? "5 → 20 → 40%" : "1 → 10 → 50 → 100%"}.
        </p>
        <div className="flex flex-col gap-3">
        <SectionTitle>Variants · config JSON, checked against its schema</SectionTitle>
        <table className="w-full text-sm" aria-label="Variants">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1 pr-3">Variant</th>
              <th className="py-1 pr-3">Name</th>
              <th className="py-1 pr-3">Control</th>
              <th className="py-1 pr-3">Weight (%)</th>
              <th className="py-1 pr-3">Params (JSON: key.field → value)</th>
              <th className="py-1" />
            </tr>
          </thead>
          <tbody>
            {form.variants.map((v, i) => (
              <tr key={i} className="border-t border-slate-100 align-top">
                <td className="py-2 pr-3">
                  <TextField
                    size="small"
                    value={v.id}
                    disabled={!editable}
                    onChange={(event) => setVariant(i, { id: event.target.value })}
                    slotProps={{
                      htmlInput: { maxLength: 32, "aria-label": "Variant id" },
                    }}
                    sx={{ width: 110 }}
                  />
                </td>
                <td className="py-2 pr-3">
                  <TextField
                    size="small"
                    value={v.name}
                    disabled={!specEditable}
                    onChange={(event) => setVariant(i, { name: event.target.value })}
                    slotProps={{
                      htmlInput: {
                        maxLength: 80,
                        "aria-label": "Variant name",
                      },
                    }}
                    sx={{ width: 160 }}
                  />
                </td>
                <td className="py-3 pr-3">
                  <input
                    type="radio"
                    name="control"
                    aria-label={`${v.id} is the control`}
                    checked={v.control}
                    disabled={!editable}
                    onChange={() => setControl(i)}
                  />
                </td>
                <td className="py-2 pr-3">
                  <TextField
                    size="small"
                    type="number"
                    value={v.weight}
                    disabled={!editable}
                    onChange={(event) => setVariant(i, { weight: event.target.value })}
                    slotProps={{
                      htmlInput: {
                        min: 0,
                        max: 100,
                        step: 0.01,
                        "aria-label": "Weight",
                      },
                    }}
                    sx={{ width: 110 }}
                  />
                </td>
                <td className="py-2 pr-3 w-full">
                  <TextField
                    size="small"
                    fullWidth
                    multiline
                    minRows={1}
                    value={v.params}
                    disabled={!editable || v.control}
                    placeholder={v.control ? "The control serves the live config" : '{ "lobby.some_field": 1 }'}
                    onChange={(event) => setVariant(i, { params: event.target.value })}
                    slotProps={{
                      htmlInput: {
                        style: { fontFamily: "monospace" },
                        "aria-label": "Params",
                      },
                    }}
                  />
                </td>
                <td className="py-2 text-right">
                  <Button
                    size="small"
                    color="error"
                    disabled={!editable || form.variants.length <= 2}
                    onClick={() => removeVariant(i)}
                  >
                    Remove
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex items-center gap-3">
          <Button size="small" disabled={!editable || form.variants.length >= 8} onClick={addVariant}>
            Add variant
          </Button>
          <Button
            size="small"
            variant="outlined"
            disabled={checking || problems.length > 0}
            onClick={() => void validate()}
          >
            Validate JSON
          </Button>
          {server &&
            (server.valid ? (
              <Chip size="small" color="success" variant="outlined" label="Schema OK" />
            ) : (
              <Chip size="small" color="error" variant="outlined" label="Schema errors · see Collision check" />
            ))}
          {problems.length > 0 && <Chip size="small" color="error" variant="outlined" label="JSON errors" />}
          <span className="text-sm text-slate-600">
            Weights add up to {pct(exp.variants.reduce((sum, v) => sum + v.weight_bp, 0))} (must be 100%) · 2 to 8
            variants, exactly one control.
          </span>
        </div>
        </div>
      </Paper>

      <Paper className="p-4 flex flex-col gap-3">
        <SectionTitle>Sample size</SectionTitle>
        <div className="grid gap-3 md:grid-cols-3">
          {SPEC_FIELDS.filter(([key]) => ["sample"].includes(key)).map(([key, label, max]) => (
            <TextField
              key={key}
              label={label}
              size="small"
              value={specForm[key]}
              disabled={!specEditable}
              multiline={max >= 500}
              onChange={(event) =>
                setSpec(
                  key,
                  key === "primary" || key === "exposure" ? event.target.value.toUpperCase() : event.target.value,
                )
              }
              slotProps={{ htmlInput: { maxLength: max } }}
            />
          ))}
          <TextField
            type="datetime-local"
            label="Planned start (Riyadh)"
            size="small"
            value={specForm.start}
            disabled={!specEditable}
            onChange={(event) => setSpec("start", event.target.value)}
            slotProps={{ inputLabel: { shrink: true } }}
          />
          <TextField
            type="datetime-local"
            label="Planned end (Riyadh)"
            size="small"
            value={specForm.end}
            disabled={!specEditable}
            onChange={(event) => setSpec("end", event.target.value)}
            slotProps={{ inputLabel: { shrink: true } }}
          />
        </div>
        <StubNote>{COPY.sampleStub}</StubNote>
      </Paper>

      <Paper className="p-4 flex flex-col gap-3">
        <SectionTitle>Decision rule · {COPY.ruleTag}</SectionTitle>
        <div className="grid gap-3 md:grid-cols-2">
          {SPEC_FIELDS.filter(([key]) => ["rule", "owner"].includes(key)).map(([key, label, max]) => (
            <TextField
              key={key}
              label={label}
              size="small"
              value={specForm[key]}
              disabled={!specEditable}
              multiline={max >= 500}
              onChange={(event) =>
                setSpec(
                  key,
                  key === "primary" || key === "exposure" ? event.target.value.toUpperCase() : event.target.value,
                )
              }
              slotProps={{ htmlInput: { maxLength: max } }}
            />
          ))}
        </div>
        {specEditable &&
          specOut.problems.map((p) => (
            <Alert key={p} severity="error">
              {p}
            </Alert>
          ))}
        {existing && !specEditable && allowed && (
          <Alert severity="info">The spec is fixed after approval; shift the planned dates in the Calendar.</Alert>
        )}
        <StubNote>{COPY.submitStub}</StubNote>
      </Paper>

      <Paper className="p-4 flex flex-col gap-3">
        <SectionTitle>Collision check</SectionTitle>
        {problems.map((p) => (
          <Alert key={p} severity="error">
            {p}
          </Alert>
        ))}
        {reviewOnly.map((p) => (
          <Alert key={p} severity="warning">
            Before review: {p} (a draft can be saved without it)
          </Alert>
        ))}
        <Issues issues={issues} empty="No collisions: layer, params and traffic fit the live tests." />
        {server &&
          (server.valid ? (
            <Alert severity="success">
              The game accepts this registry.
              {server.approval_required ? ` Going live needs approval: ${server.approval_required}.` : ""}
            </Alert>
          ) : (
            <div className="flex flex-col gap-2">
              {server.issues.map((issue) => (
                <Alert key={`${issue.path}${issue.message}`} severity="error">
                  {issue.path ? `${issue.path}: ` : ""}
                  {issue.message}
                </Alert>
              ))}
            </div>
          ))}
        <StubNote>
          These checks only show problems early; the game validates every save. Collision check also asks the game to
          validate the whole registry without saving.
        </StubNote>
      </Paper>

      <ReasonDialog
        open={!!pending}
        busy={busy}
        title={
          pending === "review"
            ? `Submit ${exp.exp_id} for review`
            : pending === "spec"
              ? `Save the ${exp.exp_id} spec`
              : `Save ${exp.exp_id} as draft`
        }
        confirmLabel={pending === "review" ? "Submit" : pending === "spec" ? "Save spec" : "Save draft"}
        onClose={() => setPending(null)}
        onConfirm={(reason) => void save(reason)}
      >
        <p className="text-sm">
          {pending === "review"
            ? "The spec is saved, then the test moves to In review in a new draft of the registry."
            : pending === "spec"
              ? "Only the spec and variant names are saved; the registry is unchanged."
              : "The spec is saved and the test is kept in state Draft in a new draft of the registry. Nothing goes live."}
        </p>
      </ReasonDialog>
    </>
  );
};

/**
 * ADM-30 Builder: one experiment of the `ab` registry (`?id=EX-###` to edit,
 * else a new one) and its stored spec (§65 M2). Saves the spec, then a draft
 * of the whole registry; Submit for review sets the state to review, which
 * the game refuses while the spec is incomplete or a freeze window is hit.
 */
const ExpBuilder = () => {
  const data = useExperimentsData();
  const [params] = useSearchParams();
  const id = params.get("id");
  const name = id ? data.working?.experiments.find((e) => e.exp_id === id)?.name : undefined;
  return (
    <ExpPage
      data={data}
      title={id ? `${id} · ${name ?? "Experiment builder"}` : "Experiment builder"}
      subtitle={
        id ? "Registry, variants and collision check." : "New experiment: registry, variants and collision check."
      }
    >
      {(ab) => {
        const existing = id ? ab.experiments.find((e) => e.exp_id === id) : undefined;
        if (id && !existing) return <Alert severity="warning">{id} is not in the registry.</Alert>;
        if (!data.gov && !data.govFailed) return <RingLoader size="sm" label="Loading the spec" />;
        // A test that is only in a draft has no live registry row: its spec comes from `unregistered_specs`.
        const saved = id ? data.specOf(id) : null;
        const names = variantNames(saved);
        return (
          <Editor
            key={`${id ?? "new"}:${saved?.spec?.updated_at ?? ""}`}
            data={data}
            ab={ab}
            existing={existing}
            expId={nextExpId(ab.experiments)}
            spec={{ stored: saved?.spec ?? null, names }}
          />
        );
      }}
    </ExpPage>
  );
};

export default ExpBuilder;
