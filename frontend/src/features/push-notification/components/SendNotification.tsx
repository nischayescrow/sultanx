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
  saveDraft,
  searchGroups,
  sendCampaign,
  sendTest,
  updateDraft,
  type PushContentPayload,
} from "../services/push-notification.service";
import {
  apiError,
  playerLabel,
  type NotificationGroup,
  type PushCampaign,
  type PushDataPair,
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

const SendNotification = ({ draft, visible, onQueued }: Props) => {
  const sendKey = useRef(crypto.randomUUID());
  const testKey = useRef(crypto.randomUUID());
  const [draftId, setDraftId] = useState<string | null>(null);
  const [titleEn, setTitleEn] = useState("");
  const [bodyEn, setBodyEn] = useState("");
  const [titleAr, setTitleAr] = useState("");
  const [bodyAr, setBodyAr] = useState("");
  const [deepLink, setDeepLink] = useState("");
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
  const [testPlayer, setTestPlayer] = useState<SelectedPlayer | null>(null);
  const [testQuery, setTestQuery] = useState("");
  const [testHits, setTestHits] = useState<UserDoc[]>([]);
  const [scheduledAt, setScheduledAt] = useState("");
  const [confirmAll, setConfirmAll] = useState(false);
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
      try {
        const res = await previewAudience({
          audienceType,
          playerIds: audienceType === 0 ? players.map((player) => player.id) : undefined,
          groupId: audienceType === 1 ? groupId || undefined : undefined,
          crewId: audienceType === 2 ? crew?.id : undefined,
        });
        setPreview(res.data);
      } catch {
        setPreview(null);
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [audienceType, players, groupId, crew]);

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
      data: data.length ? data : undefined,
      audienceType,
      playerIds:
        audienceType === 0 ? players.map((player) => player.id) : undefined,
      groupId: audienceType === 1 ? groupId : undefined,
      crewId: audienceType === 2 ? crew?.id : undefined,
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
    return true;
  };

  const remember = (campaign: PushCampaign) => {
    setDraftId(campaign.status === 0 ? campaign.id : null);
  };

  const onSaveDraft = async () => {
    if (!validateContent()) return;
    setBusy(true);
    try {
      const body = payload();
      const res = draftId
        ? await updateDraft(draftId, body)
        : await saveDraft(body);
      toast.success(res.data.message);
      remember(res.data.data);
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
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
      onQueued();
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  const onTest = async () => {
    if (!validateContent()) return;
    if (!testPlayer) {
      toast.error("Choose a player for the test");
      return;
    }
    setBusy(true);
    try {
      const body = payload();
      const res = await sendTest({
        titleEn: body.titleEn,
        bodyEn: body.bodyEn,
        titleAr: body.titleAr,
        bodyAr: body.bodyAr,
        deepLink: body.deepLink,
        data: body.data,
        userId: testPlayer.id,
        idempotencyKey: testKey.current,
      });
      toast.success(res.data.message);
      testKey.current = crypto.randomUUID();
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
        label="Deep link"
        placeholder="store, season, event"
        value={deepLink}
        onChange={(event) => setDeepLink(event.target.value)}
        helperText="Sent to the game so the notification can open a screen."
      />

      <div className="flex flex-col gap-2">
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
              with token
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

      {preview && (
        <p className="text-sm text-slate-600">
          Audience size {preview.audienceSize}. Deliverable now{" "}
          {preview.deliverable} (active account with a device token).
        </p>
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

      <TextField
        label="Schedule"
        type="datetime-local"
        value={scheduledAt}
        onChange={(event) => setScheduledAt(event.target.value)}
        InputLabelProps={{ shrink: true }}
        helperText="Leave empty to send as soon as you press Send."
      />

      <div className="border border-slate-200 rounded-md p-3 flex flex-col gap-2">
        <p className="font-semibold">Test on one player</p>
        <TextField
          label="Search test player"
          value={testQuery}
          onChange={(event) => {
            const value = event.target.value;
            setTestQuery(value);
            void searchPeople(value, setTestHits).catch(() => setTestHits([]));
          }}
        />
        {testHits.map((user) => (
          <button
            key={user.id}
            type="button"
            className="text-left px-3 py-2 hover:bg-slate-50"
            onClick={() => {
              setTestPlayer({
                id: user.id,
                playerId: user.playerId,
                label: playerLabel(user),
              });
              setTestQuery("");
              setTestHits([]);
            }}
          >
            {playerLabel(user)} · {user.playerId}
          </button>
        ))}
        {testPlayer && (
          <p className="text-sm">
            Test player: {testPlayer.label} · {testPlayer.playerId}
          </p>
        )}
        <div>
          <Button variant="outlined" disabled={busy} onClick={() => void onTest()}>
            Send test
          </Button>
        </div>
      </div>

      <div className="flex gap-2">
        <Button variant="outlined" disabled={busy} onClick={() => void onSaveDraft()}>
          Save draft
        </Button>
        <Button variant="contained" disabled={busy} onClick={() => void onSend()}>
          {busy ? <CircularProgress size={18} color="inherit" /> : scheduledAt ? "Schedule" : "Send"}
        </Button>
      </div>
    </div>
  );
};

export default SendNotification;
