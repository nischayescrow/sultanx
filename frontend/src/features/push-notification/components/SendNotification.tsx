import { useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import type { RootState } from "../../../store/store";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import toast from "react-hot-toast";
import { searchCrews } from "../../crew/services/crew.service";
import type { CrewDoc } from "../../crew/types/crew.type";
import { searchUsers } from "../../user/services/user.service";
import type { UserDoc } from "../../user/user.type";
import {
  fetchGuardrails,
  fetchSegments,
  previewAudience,
  saveDraft,
  searchGroups,
  submitCampaignReview,
  updateDraft,
  type PushContentPayload,
} from "../services/push-notification.service";
import { canPush } from "../push-access";
import { fetchReadyTemplates } from "../services/template.service";
import type { ReadyTemplate } from "../template.type";
import {
  apiError,
  playerLabel,
  type NotificationGroup,
  type PushCampaign,
  type PushDataPair,
  type PushPlayerFilter,
  type PushPreview,
} from "../push-notification.type";

type SelectedPlayer = {
  id: string;
  playerId: string;
  label: string;
};

type Props = {
  draft: PushCampaign | null;
  visible: boolean;
  onQueued: () => void;
};

const emptyPair = (): PushDataPair => ({ key: "", value: "" });

const RANKS = [
  { value: 6, label: "Salik" },
  { value: 5, label: "Saqr" },
  { value: 4, label: "Fursan" },
  { value: 3, label: "Ameer" },
  { value: 2, label: "Malik" },
  { value: 1, label: "Sultan X" },
];

const emptyPlayerFilter = () => ({
  ranks: [] as number[],
  levelMin: "",
  levelMax: "",
  inactiveDays: "",
  platform: "",
  language: "",
  tutorialIncomplete: false,
  notInCrew: false,
});

const toFilterPayload = (
  filter: ReturnType<typeof emptyPlayerFilter>,
): PushPlayerFilter | undefined => {
  const levelMin = filter.levelMin === "" ? undefined : Number(filter.levelMin);
  const levelMax = filter.levelMax === "" ? undefined : Number(filter.levelMax);
  const payload: PushPlayerFilter = {
    ranks: filter.ranks,
    levelMin,
    levelMax,
    inactiveDays: filter.inactiveDays === "" ? undefined : Number(filter.inactiveDays),
    platform: filter.platform === "" ? undefined : Number(filter.platform),
    language: filter.language || undefined,
    tutorialIncomplete: filter.tutorialIncomplete || undefined,
    notInCrew: filter.notInCrew || undefined,
  };
  const active =
    (payload.ranks?.length ?? 0) > 0 ||
    payload.levelMin != null ||
    payload.levelMax != null ||
    payload.inactiveDays != null ||
    payload.platform != null ||
    !!payload.language ||
    payload.tutorialIncomplete ||
    payload.notInCrew;
  return active ? payload : undefined;
};

const toLocalInput = (value?: string | null) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const SendNotification = ({ draft, visible, onQueued }: Props) => {
  const [draftId, setDraftId] = useState<string | null>(null);
  const [titleEn, setTitleEn] = useState("");
  const [bodyEn, setBodyEn] = useState("");
  const [pairs, setPairs] = useState<PushDataPair[]>([]);
  const [audienceType, setAudienceType] = useState(0);
  const [players, setPlayers] = useState<SelectedPlayer[]>([]);
  const [playerQuery, setPlayerQuery] = useState("");
  const [playerHits, setPlayerHits] = useState<UserDoc[]>([]);
  const [groupId, setGroupId] = useState("");
  const [groups, setGroups] = useState<NotificationGroup[]>([]);
  const [crew, setCrew] = useState<{ id: string; label: string } | null>(null);
  const [crewQuery, setCrewQuery] = useState("");
  const [crewHits, setCrewHits] = useState<CrewDoc[]>([]);
  const [scheduledAt, setScheduledAt] = useState("");
  const [confirmAll, setConfirmAll] = useState(false);
  const [confirmFilter, setConfirmFilter] = useState(false);
  const [playerFilter, setPlayerFilter] = useState(emptyPlayerFilter);
  const [preview, setPreview] = useState<PushPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState<ReadyTemplate[]>([]);
  const [ntId, setNtId] = useState("");
  const [variant, setVariant] = useState("");
  const [scheduleMode, setScheduleMode] = useState(0);
  const [localTime, setLocalTime] = useState(false);
  const [holdout, setHoldout] = useState("");
  const [repeatEvery, setRepeatEvery] = useState(1);
  const [variantB, setVariantB] = useState("");
  const [splitPercent, setSplitPercent] = useState("50");
  const [segmentId, setSegmentId] = useState("");
  const [segments, setSegments] = useState<{ id: string; name: string; available: boolean }[]>([]);
  const role = useSelector((state: RootState) => state.user.data?.role);
  const canWrite = canPush(role, "writeCampaign");
  const [reviewNote, setReviewNote] = useState("");
  const [capsLine, setCapsLine] = useState("");
  const submitKey = useRef(crypto.randomUUID());

  useEffect(() => {
    if (!visible) return;
    searchGroups("", 100, 0)
      .then((res) => setGroups(res.data.data ?? []))
      .catch(() => setGroups([]));
    fetchReadyTemplates()
      .then((res) => setReady(res.data.data ?? []))
      .catch(() => setReady([]));
    fetchSegments()
      .then((res) => setSegments(res.data.data ?? []))
      .catch(() => setSegments([]));
    fetchGuardrails()
      .then((res) => {
        const data = res.data.data;
        if (!data) return;
        setCapsLine(
          `Saved caps: ${data.dailyCap} per player per day, ${data.weeklyCap} per player per week. Quiet hours ${data.quietStart}–${data.quietEnd}. The worker applies these caps. Quiet hours use ${data.fallbackTimezone || "Asia/Riyadh"} when a player has no timezone.`,
        );
      })
      .catch(() => setCapsLine(""));
  }, [visible]);

  useEffect(() => {
    if (!draft) return;
    setDraftId(draft.id);
    setTitleEn(draft.titleEn ?? "");
    setBodyEn(draft.bodyEn ?? "");
    setNtId(draft.ntId ?? "");
    setVariant(draft.templateVariant ?? "");
    setScheduleMode(draft.scheduleMode === 1 ? 1 : 0);
    setLocalTime(draft.localTime === true);
    setHoldout(
      draft.holdoutPercent != null ? String(draft.holdoutPercent) : "",
    );
    setRepeatEvery(draft.repeatEvery === 2 ? 2 : 1);
    setVariantB(draft.templateVariantB ?? "");
    setSplitPercent(draft.splitPercent != null ? String(draft.splitPercent) : "50");
    setSegmentId(draft.segmentId ?? "");
    setReviewNote(draft.reviewComment ?? "");
    setPairs(draft.data ?? []);
    setAudienceType(draft.audienceType ?? 0);
    setGroupId(draft.groupId ?? "");
    setCrew(
      draft.crewId
        ? { id: draft.crewId, label: draft.audienceLabel || "Crew" }
        : null,
    );
    setPlayers(
      (draft.players ?? []).map((player) => ({
        id: player.id,
        playerId: player.playerId,
        label: playerLabel(player),
      })),
    );
    setScheduledAt(toLocalInput(draft.scheduledAt));
    setConfirmAll(false);
    setConfirmFilter(false);
    const saved = draft.playerFilter;
    setPlayerFilter({
      ranks: saved?.ranks ?? [],
      levelMin: saved?.levelMin != null ? String(saved.levelMin) : "",
      levelMax: saved?.levelMax != null ? String(saved.levelMax) : "",
      inactiveDays: saved?.inactiveDays != null ? String(saved.inactiveDays) : "",
      platform: saved?.platform != null ? String(saved.platform) : "",
      language: saved?.language ?? "",
      tutorialIncomplete: saved?.tutorialIncomplete === true,
      notInCrew: saved?.notInCrew === true,
    });
  }, [draft]);

  useEffect(() => {
    const timer = window.setTimeout(async () => {
      if (audienceType === 0 && players.length === 0) {
        setPreview({ audienceSize: 0, deliverable: 0 });
        return;
      }
      if (audienceType === 1 && !groupId) {
        setPreview(null);
        return;
      }
      if (audienceType === 2 && !crew) {
        setPreview(null);
        return;
      }
      const filterPayload = audienceType === 4 ? toFilterPayload(playerFilter) : undefined;
      if (audienceType === 4 && !filterPayload) {
        setPreview(null);
        return;
      }
      if (audienceType === 5 && !segmentId) {
        setPreview(null);
        return;
      }
      try {
        const res = await previewAudience({
          audienceType,
          playerIds: audienceType === 0 ? players.map((player) => player.id) : undefined,
          groupId: audienceType === 1 ? groupId || undefined : undefined,
          crewId: audienceType === 2 ? crew?.id : undefined,
          segmentId: audienceType === 5 ? segmentId : undefined,
          playerFilter: filterPayload,
        });
        setPreview(res.data);
      } catch {
        setPreview(null);
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [audienceType, players, groupId, crew, playerFilter, segmentId]);

  const searchPeople = async (
    text: string,
    setHits: (rows: UserDoc[]) => void,
  ) => {
    if (text.trim().length < 1) {
      setHits([]);
      return;
    }
    const res = await searchUsers(text.trim(), 8, 0);
    setHits(res.data.data ?? []);
  };

  const typeOptions = [
    ...new Map(ready.map((item) => [item.ntId, item])).values(),
  ];
  const variantOptions = ready.filter((item) => item.ntId === ntId);
  const selected =
    ready.find((item) => item.ntId === ntId && item.variant === variant) ??
    null;

  const payload = (): PushContentPayload => {
    const data = pairs
      .map((pair) => ({ key: pair.key.trim(), value: pair.value }))
      .filter((pair) => pair.key.length > 0);
    const body: PushContentPayload = {
      titleEn: selected?.english.title ?? titleEn.trim(),
      bodyEn: selected?.english.body ?? bodyEn.trim(),
      titleAr: selected?.arabic.title || undefined,
      bodyAr: selected?.arabic.body || undefined,
      deepLink: selected?.english.deepLink || selected?.arabic.deepLink || undefined,
      imageUrl: selected?.english.imageUrl || selected?.arabic.imageUrl || undefined,
      ntId: selected?.ntId,
      variant: selected?.variant,
      scheduleMode,
      localTime,
      holdoutPercent: holdout === "" ? undefined : Number(holdout),
      variantB: variantB || undefined,
      splitPercent: variantB ? Number(splitPercent) : undefined,
      repeatEvery: scheduleMode === 1 ? repeatEvery : undefined,
      segmentId: audienceType === 5 ? segmentId : undefined,
      data: data.length ? data : undefined,
      audienceType,
      playerIds:
        audienceType === 0 ? players.map((player) => player.id) : undefined,
      groupId: audienceType === 1 ? groupId : undefined,
      crewId: audienceType === 2 ? crew?.id : undefined,
      playerFilter: audienceType === 4 ? toFilterPayload(playerFilter) : undefined,
    };
    if (scheduledAt) {
      body.scheduledAt = new Date(scheduledAt).toISOString();
    }
    return body;
  };

  const validateContent = () => {
    if (!selected) {
      toast.error("Choose a submitted English and Arabic template");
      return false;
    }
    if (variantB && variantB === variant) {
      toast.error("The second variant must be different from the first");
      return false;
    }
    if (scheduleMode === 1 && repeatEvery !== 1 && repeatEvery !== 2) {
      toast.error("Choose a daily or weekly repeat");
      return false;
    }
    if (holdout !== "") {
      const percent = Number(holdout);
      if (!Number.isInteger(percent) || percent < 0 || percent > 100) {
        toast.error("Holdout must be a whole number from 0 to 100");
        return false;
      }
    }
    return true;
  };

  const validateAudience = () => {
    if (audienceType === 0 && players.length === 0) {
      toast.error("Select at least one player");
      return false;
    }
    if (audienceType === 1 && !groupId) {
      toast.error("Select a group");
      return false;
    }
    if (audienceType === 2 && !crew) {
      toast.error("Select a crew");
      return false;
    }
    if (audienceType === 3 && !confirmAll) {
      toast.error("Confirm the send to all active users");
      return false;
    }
    if (audienceType === 5 && !segmentId) {
      toast.error("Select a segment");
      return false;
    }
    if (audienceType === 5 && (preview?.audienceSize ?? 0) === 0) {
      toast.error("This segment has no players to send to");
      return false;
    }
    if (audienceType === 4) {
      const filter = toFilterPayload(playerFilter);
      if (!filter) {
        toast.error("Choose at least one player filter");
        return false;
      }
      const levelMin = filter.levelMin;
      const levelMax = filter.levelMax;
      if (
        (levelMin != null && (!Number.isInteger(levelMin) || levelMin < 1 || levelMin > 50)) ||
        (levelMax != null && (!Number.isInteger(levelMax) || levelMax < 1 || levelMax > 50))
      ) {
        toast.error("Level must be a whole number from 1 to 50");
        return false;
      }
      if (levelMin != null && levelMax != null && levelMin > levelMax) {
        toast.error("Level from cannot be higher than level to");
        return false;
      }
      if (!confirmFilter) {
        toast.error("Confirm the send to players who match these filters");
        return false;
      }
    }
    return true;
  };

  const onSaveDraft = async () => {
    if (!validateContent()) return;
    setBusy(true);
    try {
      const body = payload();
      const res = draftId
        ? await updateDraft(draftId, body)
        : await saveDraft(body);
      setDraftId(res.data.data.id);
      toast.success(res.data.message);
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  const onSubmitReview = async () => {
    if (!validateContent() || !validateAudience()) return;
    setBusy(true);
    try {
      const res = await submitCampaignReview({
        ...payload(),
        id: draftId ?? undefined,
        idempotencyKey: draftId ? undefined : submitKey.current,
      });
      submitKey.current = crypto.randomUUID();
      toast.success(res.data.message);
      setDraftId(null);
      setConfirmAll(false);
      setConfirmFilter(false);
      onQueued();
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {reviewNote && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Returned from review: {reviewNote}
        </p>
      )}
      <div className="flex flex-col gap-3">
        {ready.length === 0 && (
          <p className="text-sm text-slate-600">
            No templates are ready. In Template library, save English and
            Arabic for the same type and variant, then submit them for review.
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <TextField
            select
            label="Notification type"
            value={ntId}
            onChange={(event) => {
              const nextId = event.target.value;
              const nextVariants = ready.filter((item) => item.ntId === nextId);
              setNtId(nextId);
              setVariant((current) =>
                nextVariants.some((item) => item.variant === current)
                  ? current
                  : (nextVariants[0]?.variant ?? ""),
              );
            }}
            sx={{ minWidth: 280, flex: 1 }}
          >
            <MenuItem value="">Select a type</MenuItem>
            {typeOptions.map((item) => (
              <MenuItem key={item.ntId} value={item.ntId}>
                {item.ntId} · {item.ntName}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="Variant"
            value={variant}
            onChange={(event) => setVariant(event.target.value)}
            sx={{ width: 140 }}
            disabled={!ntId}
          >
            <MenuItem value="">Select</MenuItem>
            {variantOptions.map((item) => (
              <MenuItem key={item.variant} value={item.variant}>
                {item.variant}
              </MenuItem>
            ))}
          </TextField>
        </div>
        {selected && (
          <p className="text-sm text-slate-600">
            {selected.category} · {selected.channel} · {selected.priority}
          </p>
        )}
        {selected && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="border border-slate-200 rounded-md p-4">
              <p className="text-xs font-semibold text-slate-500">English</p>
              <p className="font-semibold mt-1">{selected.english.title}</p>
              <p className="text-sm whitespace-pre-wrap mt-1">{selected.english.body}</p>
              <p className="text-sm font-semibold text-primary mt-2">
                {selected.english.cta}
              </p>
            </div>
            <div
              dir="rtl"
              lang="ar"
              className="border border-slate-200 rounded-md p-4"
            >
              <p className="text-xs font-semibold text-slate-500">Arabic</p>
              <p className="font-semibold mt-1">{selected.arabic.title}</p>
              <p className="text-sm whitespace-pre-wrap mt-1">{selected.arabic.body}</p>
              <p className="text-sm font-semibold text-primary mt-2">
                {selected.arabic.cta}
              </p>
            </div>
          </div>
        )}
        {selected && (selected.english.imageUrl || selected.arabic.imageUrl) && (
          <p className="text-sm break-all text-slate-600">
            Image: {selected.english.imageUrl || selected.arabic.imageUrl}
          </p>
        )}
        {selected?.english.deepLink && (
          <p className="text-sm text-slate-600">
            Deep link: {selected.english.deepLink}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2 mb-[14px]">
        <div className="flex items-center justify-between">
          <p className="font-semibold">Extra data</p>
          <Button
            type="button"
            onClick={() => setPairs((current) => [...current, emptyPair()])}
            disabled={pairs.length >= 10}
          >
            Add field
          </Button>
        </div>
        {pairs.map((pair, index) => (
          <div key={index} className="flex gap-2">
            <TextField
              label="Key"
              value={pair.key}
              onChange={(event) =>
                setPairs((current) =>
                  current.map((item, itemIndex) =>
                    itemIndex === index
                      ? { ...item, key: event.target.value }
                      : item,
                  ),
                )
              }
            />
            <TextField
              label="Value"
              value={pair.value}
              fullWidth
              onChange={(event) =>
                setPairs((current) =>
                  current.map((item, itemIndex) =>
                    itemIndex === index
                      ? { ...item, value: event.target.value }
                      : item,
                  ),
                )
              }
            />
            <Button
              color="error"
              onClick={() =>
                setPairs((current) =>
                  current.filter((_, itemIndex) => itemIndex !== index),
                )
              }
            >
              Remove
            </Button>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          ["Players", 0],
          ["Group", 1],
          ["Crew", 2],
          ["All active users", 3],
          ["Filtered", 4],
          ["Segment", 5],
        ].map(([label, value]) => (
          <button
            key={label}
            type="button"
            className={`px-3 py-2 rounded-md text-sm font-semibold ${
              audienceType === value
                ? "bg-primary text-white"
                : "bg-slate-100 text-black"
            }`}
            onClick={() => {
              setAudienceType(Number(value));
              setConfirmAll(false);
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {audienceType === 0 && (
        <div className="flex flex-col gap-2">
          <TextField
            label="Search players"
            value={playerQuery}
            onChange={(event) => {
              const value = event.target.value;
              setPlayerQuery(value);
              void searchPeople(value, setPlayerHits).catch(() =>
                setPlayerHits([]),
              );
            }}
          />
          {playerHits.length > 0 && (
            <div className="border border-slate-200 rounded-md">
              {playerHits.map((user) => (
                <button
                  key={user.id}
                  type="button"
                  className="w-full text-left px-3 py-2 hover:bg-slate-50"
                  onClick={() => {
                    setPlayers((current) => {
                      if (current.some((item) => item.id === user.id)) {
                        return current;
                      }
                      if (current.length >= 100) {
                        toast.error("Select at most 100 players. Use a group for more.");
                        return current;
                      }
                      return [
                        ...current,
                        {
                          id: user.id,
                          playerId: user.playerId,
                          label: playerLabel(user),
                        },
                      ];
                    });
                    setPlayerQuery("");
                    setPlayerHits([]);
                  }}
                >
                  {playerLabel(user)} · {user.playerId}
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {players.map((player) => (
              <button
                key={player.id}
                type="button"
                className="px-2 py-1 rounded-full bg-slate-100 text-sm"
                onClick={() =>
                  setPlayers((current) =>
                    current.filter((item) => item.id !== player.id),
                  )
                }
              >
                {player.label} ×
              </button>
            ))}
          </div>
        </div>
      )}

      {audienceType === 1 && (
        <TextField
          select
          label="Group"
          value={groupId}
          onChange={(event) => setGroupId(event.target.value)}
        >
          <MenuItem value="">Select a group</MenuItem>
          {groups.map((group) => (
            <MenuItem key={group.id} value={group.id}>
              {group.name} · {group.memberCount} players · {group.deliverable}{" "}
              with a device
            </MenuItem>
          ))}
        </TextField>
      )}

      {audienceType === 2 && (
        <div className="flex flex-col gap-2">
          <TextField
            label="Search crews"
            value={crewQuery}
            onChange={(event) => {
              const value = event.target.value;
              setCrewQuery(value);
              if (value.trim().length < 1) {
                setCrewHits([]);
                return;
              }
              searchCrews(value.trim(), 8, 0)
                .then((res) => setCrewHits(res.data.data ?? []))
                .catch(() => setCrewHits([]));
            }}
          />
          {crewHits.map((item) => (
            <button
              key={item.id}
              type="button"
              className="text-left px-3 py-2 border border-slate-200 rounded-md"
              onClick={() => {
                setCrew({ id: item.id, label: `${item.name} [${item.tag}]` });
                setCrewQuery("");
                setCrewHits([]);
              }}
            >
              {item.name} [{item.tag}] · {item.memberCount} members
            </button>
          ))}
          {crew && (
            <p className="text-sm">
              Selected crew: <span className="font-semibold">{crew.label}</span>
            </p>
          )}
        </div>
      )}

      {audienceType === 5 && (
        <TextField
          select
          label="Segment"
          value={segmentId}
          onChange={(event) => setSegmentId(event.target.value)}
          helperText="Only segments with a live count can be sent."
        >
          {segments.map((segment) => (
            <MenuItem key={segment.id} value={segment.id}>
              {segment.id} {segment.name}
              {segment.available ? "" : " (count unavailable)"}
            </MenuItem>
          ))}
        </TextField>
      )}

      {audienceType === 4 && (
        <div className="border border-slate-200 rounded-md p-4 flex flex-col gap-4">
          <div>
            <p className="text-sm font-semibold mb-2">Rank</p>
            <div className="flex flex-wrap gap-2">
              {RANKS.map((rank) => {
                const selected = playerFilter.ranks.includes(rank.value);
                return (
                  <button
                    key={rank.value}
                    type="button"
                    className={`px-3 py-1.5 rounded-full text-sm font-semibold ${
                      selected ? "bg-primary text-white" : "bg-slate-100"
                    }`}
                    onClick={() =>
                      setPlayerFilter((current) => ({
                        ...current,
                        ranks: selected
                          ? current.ranks.filter((value) => value !== rank.value)
                          : [...current.ranks, rank.value],
                      }))
                    }
                  >
                    {rank.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <TextField
              label="Level from"
              type="number"
              value={playerFilter.levelMin}
              onChange={(event) =>
                setPlayerFilter((current) => ({
                  ...current,
                  levelMin: event.target.value,
                }))
              }
              className="self-start"
              sx={{ width: 140 }}
              slotProps={{ htmlInput: { min: 1, max: 50 } }}
            />
            <TextField
              label="Level to"
              type="number"
              value={playerFilter.levelMax}
              onChange={(event) =>
                setPlayerFilter((current) => ({
                  ...current,
                  levelMax: event.target.value,
                }))
              }
              className="self-start"
              sx={{ width: 140 }}
              slotProps={{ htmlInput: { min: 1, max: 50 } }}
            />
            <TextField
              select
              label="Last active"
              value={playerFilter.inactiveDays}
              onChange={(event) =>
                setPlayerFilter((current) => ({
                  ...current,
                  inactiveDays: event.target.value,
                }))
              }
              className="self-start"
              sx={{ width: 240 }}
              helperText="Account not updated for this long"
            >
              <MenuItem value="">Any time</MenuItem>
              <MenuItem value="3">Inactive 3 days</MenuItem>
              <MenuItem value="7">Inactive 7 days</MenuItem>
              <MenuItem value="14">Inactive 14 days</MenuItem>
              <MenuItem value="30">Inactive 30 days</MenuItem>
            </TextField>
            <TextField
              select
              label="Platform"
              value={playerFilter.platform}
              onChange={(event) =>
                setPlayerFilter((current) => ({
                  ...current,
                  platform: event.target.value,
                }))
              }
              className="self-start"
              sx={{ width: 180 }}
            >
              <MenuItem value="">Any platform</MenuItem>
              <MenuItem value="0">Android</MenuItem>
              <MenuItem value="1">iOS</MenuItem>
            </TextField>
            <TextField
              select
              label="Language"
              value={playerFilter.language}
              onChange={(event) =>
                setPlayerFilter((current) => ({
                  ...current,
                  language: event.target.value,
                }))
              }
              className="self-start"
              sx={{ width: 180 }}
            >
              <MenuItem value="">Any language</MenuItem>
              <MenuItem value="en">English</MenuItem>
              <MenuItem value="ar">Arabic</MenuItem>
            </TextField>
          </div>

          <label className="flex items-center gap-2 text-sm font-semibold">
            <input
              type="checkbox"
              checked={playerFilter.tutorialIncomplete}
              onChange={(event) =>
                setPlayerFilter((current) => ({
                  ...current,
                  tutorialIncomplete: event.target.checked,
                }))
              }
            />
            Tutorial not finished
          </label>
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input
              type="checkbox"
              checked={playerFilter.notInCrew}
              onChange={(event) =>
                setPlayerFilter((current) => ({
                  ...current,
                  notInCrew: event.target.checked,
                }))
              }
            />
            Not in a crew
          </label>
          <p className="text-sm text-slate-600">
            Filters combine. A player must match every filter you set. Last
            active uses the account update time. Tutorial not finished means
            the player is still on the starting step.
          </p>
        </div>
      )}

      {preview && (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-slate-600">
            Audience size {preview.audienceSize}. Deliverable now{" "}
            {preview.deliverable} (active account with a device registration).
          </p>
          {preview.avgPushesToday != null && preview.avgPushesWeek != null && (
            <p className="text-sm text-slate-600">
              This audience already averages {preview.avgPushesToday} marketing
              pushes today and {preview.avgPushesWeek} this week.
            </p>
          )}
          {capsLine && <p className="text-sm text-slate-600">{capsLine}</p>}
          {audienceType === 4 && (
            <div className="border border-slate-200 rounded-md max-h-60 overflow-y-auto">
              {(preview.players ?? []).map((player) => (
                <p
                  key={player.playerId}
                  className="px-3 py-2 text-sm border-b border-slate-100 last:border-b-0"
                >
                  {playerLabel(player)} · {player.playerId}
                  {!player.hasToken ? " · No device" : ""}
                </p>
              ))}
              {(preview.players ?? []).length === 0 && (
                <p className="px-3 py-2 text-sm text-slate-500">
                  No players match these filters.
                </p>
              )}
            </div>
          )}
          {audienceType === 4 &&
            preview.audienceSize > (preview.players?.length ?? 0) && (
              <p className="text-sm text-slate-500">
                Showing {preview.players?.length ?? 0} of {preview.audienceSize}
              </p>
            )}
        </div>
      )}

      {audienceType === 3 && (
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input
            type="checkbox"
            checked={confirmAll}
            onChange={(event) => setConfirmAll(event.target.checked)}
          />
          I confirm sending this to all active users
        </label>
      )}

      {audienceType === 4 && (
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input
            type="checkbox"
            checked={confirmFilter}
            onChange={(event) => setConfirmFilter(event.target.checked)}
          />
          I confirm sending to every active player who matches these filters
        </label>
      )}

      <div className="flex flex-wrap gap-3 items-start">
        <TextField
          select
          label="Schedule type"
          value={String(scheduleMode)}
          onChange={(event) => setScheduleMode(Number(event.target.value))}
          sx={{ width: 200 }}
          helperText={scheduleMode === 1 ? "Repeats after a successful send." : "One send."}
        >
          <MenuItem value="0">One time</MenuItem>
          <MenuItem value="1">Recurring</MenuItem>
        </TextField>
        {scheduleMode === 1 && (
          <TextField
            select
            label="Repeat"
            value={String(repeatEvery)}
            onChange={(event) => setRepeatEvery(Number(event.target.value))}
            sx={{ width: 160 }}
          >
            <MenuItem value="1">Daily</MenuItem>
            <MenuItem value="2">Weekly</MenuItem>
          </TextField>
        )}
        <TextField
          label="Holdout %"
          type="number"
          value={holdout}
          onChange={(event) => setHoldout(event.target.value)}
          sx={{ width: 140 }}
          helperText="Leave empty to hold nobody out. A saved percent is kept out of the send."
          slotProps={{ htmlInput: { min: 0, max: 100 } }}
        />
        <TextField
          select
          label="Second variant"
          value={variantB}
          onChange={(event) => setVariantB(event.target.value)}
          sx={{ width: 180 }}
          helperText="Optional A/B split."
        >
          <MenuItem value="">None</MenuItem>
          {variantOptions
            .filter((item) => item.variant !== variant)
            .map((item) => (
              <MenuItem key={item.variant} value={item.variant}>
                {item.variant}
              </MenuItem>
            ))}
        </TextField>
        {variantB && (
          <TextField
            label="Split % to B"
            type="number"
            value={splitPercent}
            onChange={(event) => setSplitPercent(event.target.value)}
            sx={{ width: 140 }}
            slotProps={{ htmlInput: { min: 1, max: 99 } }}
          />
        )}
      </div>
      <label className="flex items-center gap-2 text-sm font-semibold">
        <input
          type="checkbox"
          checked={localTime}
          onChange={(event) => setLocalTime(event.target.checked)}
        />
        Player local time
      </label>
      <p className="text-sm text-slate-600 -mt-2">
        Saved for later. The schedule below is still one clock time for the
        whole audience.
      </p>

      <TextField
        label="Schedule"
        type="datetime-local"
        value={scheduledAt}
        onChange={(event) => setScheduledAt(event.target.value)}
        slotProps={{ inputLabel: { shrink: true } }}
        helperText="Leave empty to send as soon as the campaign is approved."
        className="self-start"
        sx={{ width: 360, maxWidth: "100%" }}
      />

      <div className="flex flex-wrap gap-3">
        <Button variant="outlined" disabled={busy || !canWrite} onClick={() => void onSaveDraft()}>
          Save draft
        </Button>
        <Button variant="outlined" disabled={busy || !canWrite} onClick={() => void onSubmitReview()}>
          {busy ? <CircularProgress size={18} color="inherit" /> : "Submit for review"}
        </Button>
      </div>
    </div>
  );
};

export default SendNotification;
