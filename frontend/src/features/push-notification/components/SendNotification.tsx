import { useEffect, useRef, useState } from "react";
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
  previewAudience,
  searchGroups,
  sendCampaign,
  type PushContentPayload,
} from "../services/push-notification.service";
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

const SendNotification = ({ draft, visible, onQueued }: Props) => {
  const sendKey = useRef(crypto.randomUUID());
  const [draftId, setDraftId] = useState<string | null>(null);
  const [titleEn, setTitleEn] = useState("");
  const [bodyEn, setBodyEn] = useState("");
  const [titleAr, setTitleAr] = useState("");
  const [bodyAr, setBodyAr] = useState("");
  const [deepLink, setDeepLink] = useState("");
  const [imageUrl, setImageUrl] = useState("");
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

  useEffect(() => {
    if (!visible) return;
    searchGroups("", 100, 0)
      .then((res) => setGroups(res.data.data ?? []))
      .catch(() => setGroups([]));
  }, [visible]);

  useEffect(() => {
    if (!draft) return;
    setDraftId(draft.id);
    setTitleEn(draft.titleEn ?? "");
    setBodyEn(draft.bodyEn ?? "");
    setTitleAr(draft.titleAr === draft.titleEn ? "" : (draft.titleAr ?? ""));
    setBodyAr(draft.bodyAr === draft.bodyEn ? "" : (draft.bodyAr ?? ""));
    setDeepLink(draft.deepLink ?? "");
    setImageUrl(draft.imageUrl ?? "");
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
    setScheduledAt("");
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
      try {
        const res = await previewAudience({
          audienceType,
          playerIds: audienceType === 0 ? players.map((player) => player.id) : undefined,
          groupId: audienceType === 1 ? groupId || undefined : undefined,
          crewId: audienceType === 2 ? crew?.id : undefined,
          playerFilter: filterPayload,
        });
        setPreview(res.data);
      } catch {
        setPreview(null);
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [audienceType, players, groupId, crew, playerFilter]);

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

  const payload = (): PushContentPayload => {
    const data = pairs
      .map((pair) => ({ key: pair.key.trim(), value: pair.value }))
      .filter((pair) => pair.key.length > 0);
    const body: PushContentPayload = {
      titleEn: titleEn.trim(),
      bodyEn: bodyEn.trim(),
      titleAr: titleAr.trim() || undefined,
      bodyAr: bodyAr.trim() || undefined,
      deepLink: deepLink.trim() || undefined,
      imageUrl: imageUrl.trim() || undefined,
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
    if (!titleEn.trim() || !bodyEn.trim()) {
      toast.error("English title and body are required");
      return false;
    }
    const image = imageUrl.trim();
    if (image && !/^https:\/\/\S+$/i.test(image)) {
      toast.error("Image link must be a public https URL");
      return false;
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

  const onSend = async () => {
    if (!validateContent() || !validateAudience()) return;
    setBusy(true);
    try {
      const res = await sendCampaign({
        ...payload(),
        id: draftId ?? undefined,
        idempotencyKey: draftId ? undefined : sendKey.current,
      });
      toast.success(res.data.message);
      sendKey.current = crypto.randomUUID();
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
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <TextField
          label="Title (English)"
          value={titleEn}
          onChange={(event) => setTitleEn(event.target.value)}
          inputProps={{ maxLength: 120 }}
        />
        <TextField
          label="Title (Arabic, optional)"
          value={titleAr}
          onChange={(event) => setTitleAr(event.target.value)}
          inputProps={{ maxLength: 120 }}
        />
        <TextField
          label="Body (English)"
          value={bodyEn}
          onChange={(event) => setBodyEn(event.target.value)}
          multiline
          minRows={3}
          inputProps={{ maxLength: 500 }}
        />
        <TextField
          label="Body (Arabic, optional)"
          value={bodyAr}
          onChange={(event) => setBodyAr(event.target.value)}
          multiline
          minRows={3}
          inputProps={{ maxLength: 500 }}
        />
      </div>

      <TextField
        label="Image link (optional)"
        value={imageUrl}
        onChange={(event) => setImageUrl(event.target.value)}
        placeholder="https://"
        helperText="Public https image. The phone shows it when the notification is expanded."
        inputProps={{ maxLength: 1000 }}
      />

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

      <TextField
        label="Schedule"
        type="datetime-local"
        value={scheduledAt}
        onChange={(event) => setScheduledAt(event.target.value)}
        InputLabelProps={{ shrink: true }}
        helperText="Leave empty to send as soon as you press Send."
        className="self-start"
        sx={{ width: 360, maxWidth: "100%" }}
      />

      <div>
        <Button variant="contained" disabled={busy} onClick={() => void onSend()}>
          {busy ? <CircularProgress size={18} color="inherit" /> : scheduledAt ? "Schedule" : "Send"}
        </Button>
      </div>
    </div>
  );
};

export default SendNotification;
