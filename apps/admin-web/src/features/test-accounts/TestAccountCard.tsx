import { useCallback, useEffect, useRef, useState } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import toast from "react-hot-toast";
import { apiError } from "../push-notification/push-notification.type";
import {
  fetchGiftItems,
  fetchTestAccount,
  giveToTestAccount,
  newGiftKey,
  setTestAccountFlag,
  type GiftItem,
  type TestAccountStatus,
} from "./test-accounts.service";

const MAX_AMOUNT = 1_000_000;

/** A whole number 1…1,000,000; undefined when empty; null when invalid. */
const amountOf = (text: string): number | undefined | null => {
  if (!text.trim()) return undefined;
  const n = Number(text);
  return Number.isInteger(n) && n >= 1 && n <= MAX_AMOUNT ? n : null;
};

/**
 * ADM-17b Test account (M26d; Customer Support #21, Currency #8; LXP per
 * Ashish 2026-11-27): the switch
 * (Admin only) and "Give to test account" (Admin · QA). The game refuses real
 * accounts and logs every gift in ADM-39; this card only shapes the form.
 */
const TestAccountCard = ({ userId, isAdmin }: { userId: string; isAdmin: boolean }) => {
  const [status, setStatus] = useState<TestAccountStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<GiftItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [rc, setRc] = useState("");
  const [rg, setRg] = useState("");
  const [lxp, setLxp] = useState("");
  const [itemId, setItemId] = useState("");
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetchTestAccount(userId);
      setStatus(res.data);
      setError(null);
    } catch (e) {
      setStatus(null);
      setError(apiError(e));
    }
  }, [userId]);

  useEffect(() => {
    void load();
    fetchGiftItems()
      .then((res) => setItems(res.data.items ?? []))
      .catch(() => setItems([]));
  }, [load]);

  const toggle = async (on: boolean) => {
    setBusy(true);
    try {
      await setTestAccountFlag(userId, on, reason.trim());
      toast.success(on ? "Test account on" : "Test account off");
      await load();
    } catch (e) {
      toast.error(apiError(e));
    } finally {
      setBusy(false);
    }
  };

  const rcAmount = amountOf(rc);
  const rgAmount = amountOf(rg);
  const lxpAmount = amountOf(lxp);
  const giftOk =
    !!status?.isTestAccount &&
    !status.realPurchase &&
    rcAmount !== null &&
    rgAmount !== null &&
    lxpAmount !== null &&
    (rcAmount !== undefined || rgAmount !== undefined || lxpAmount !== undefined || !!itemId) &&
    reason.trim().length >= 3;

  /**
   * The idempotency key of the gift being given. Pressing Give again with the
   * same inputs (after a timeout or an error whose result is unknown) reuses it,
   * so DriftGame replays instead of giving twice. A success, or changed inputs,
   * starts a new gift with a new key.
   */
  const pendingGift = useRef<{ sig: string; key: string } | null>(null);

  const give = async () => {
    if (!giftOk) return;
    const gift = {
      rc: rcAmount ?? undefined,
      rg: rgAmount ?? undefined,
      lxp: lxpAmount ?? undefined,
      itemId: itemId || undefined,
      reason: reason.trim(),
    };
    const sig = JSON.stringify([userId, gift]);
    if (pendingGift.current?.sig !== sig) pendingGift.current = { sig, key: newGiftKey() };
    setBusy(true);
    try {
      await giveToTestAccount(userId, { ...gift, idempotencyKey: pendingGift.current.key });
      pendingGift.current = null;
      toast.success("Given · logged in ADM-39");
      setRc("");
      setRg("");
      setLxp("");
      setItemId("");
    } catch (e) {
      toast.error(apiError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Paper className="p-4 flex flex-col gap-3">
      <div className="flex justify-between">
        <p className="font-semibold">Test account</p>
        <span className="text-sm text-slate-500">Admin only</span>
      </div>
      {error && <Alert severity="warning">{error}</Alert>}
      <label className="flex items-center gap-2">
        <Switch
          checked={!!status?.isTestAccount}
          disabled={
            !isAdmin || busy || !status ||
            (!status.isTestAccount && status.realPurchase)
          }
          onChange={(e) => void toggle(e.target.checked)}
        />
        <span>Test account</span>
      </label>
      {status?.realPurchase && (
        <Alert severity="warning">
          This account has a real purchase; it cannot be a test account.
        </Alert>
      )}
      <p className="text-sm text-slate-500">
        Set by an Admin only. Blocked on any account with a real purchase. A test account is
        hidden from leaderboards, left out of analytics, gets no season-end rewards (season
        trail, Peak Rank Badge, crew season rewards; the Battle Pass works as normal), its RXP
        never counts toward a Crew score, real-money purchases are refused (store license-tester
        purchases allowed), and its anti-cheat cases are auto-closed.
      </p>

      <div className="flex justify-between mt-2">
        <p className="font-semibold">Give to test account</p>
        <span className="text-sm text-slate-500">Admin · QA</span>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <TextField size="small" label="Royal Coins" value={rc} inputMode="numeric"
          error={rcAmount === null} helperText={rcAmount === null ? "1 to 1,000,000" : " "}
          onChange={(e) => setRc(e.target.value)} />
        <TextField size="small" label="Royal Gold" value={rg} inputMode="numeric"
          error={rgAmount === null} helperText={rgAmount === null ? "1 to 1,000,000" : " "}
          onChange={(e) => setRg(e.target.value)} />
        <TextField size="small" label="LXP · 1–1,000,000" value={lxp} inputMode="numeric"
          error={lxpAmount === null}
          helperText={lxpAmount === null ? "1 to 1,000,000" : "Level-ups and level rewards are granted as normal."}
          onChange={(e) => setLxp(e.target.value)} />
        <TextField select size="small" label="Item · from catalog" value={itemId}
          onChange={(e) => setItemId(e.target.value)}>
          <MenuItem value="">None</MenuItem>
          {items.map((item) => (
            <MenuItem key={item.id} value={item.id}>{item.id} {item.name}</MenuItem>
          ))}
        </TextField>
        <TextField size="small" label="Reason" value={reason}
          placeholder="QA ticket / reason" inputProps={{ maxLength: 500 }}
          onChange={(e) => setReason(e.target.value)} />
      </div>
      <div>
        <Button variant="contained" disabled={busy || !giftOk} onClick={() => void give()}>
          Give · test accounts only
        </Button>
      </div>
      <p className="text-sm text-slate-500">
        Off until Test account is on. Every gift is logged in ADM-39.
      </p>
      <Alert severity="info">
        Support may grant Rename Cards as compensation (real accounts). RC, RG, LXP and items
        only to test accounts.
      </Alert>
    </Paper>
  );
};

export default TestAccountCard;
