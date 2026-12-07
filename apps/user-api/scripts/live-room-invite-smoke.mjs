/**
 * Live smoke: room invite socket events @ API_BASE_URL
 * Usage: node scripts/live-room-invite-smoke.mjs
 */
import { io } from 'socket.io-client';

const BASE = (process.env.API_BASE_URL || 'http://64.227.171.181:5000').replace(
  /\/$/,
  '',
);
const RUN = `room-inv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

const results = [];

function log(step, ok, detail) {
  const row = { step, ok, detail };
  results.push(row);
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${step}`, detail ?? '');
}

function waitForEvent(socket, event, timeoutMs = 12000, predicate) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, onEvent);
      reject(new Error(`Timeout waiting for "${event}"`));
    }, timeoutMs);

    function onEvent(payload) {
      if (predicate && !predicate(payload)) return;
      clearTimeout(timer);
      socket.off(event, onEvent);
      resolve(payload);
    }

    socket.on(event, onEvent);
  });
}

async function guestLogin(authId) {
  const res = await fetch(`${BASE}/auth/login/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ auth_id: authId, primaryPlatform: 0 }),
  });
  const body = await res.json();
  if (!res.ok || !body?.access_token) {
    throw new Error(`guest login ${authId}: ${res.status} ${JSON.stringify(body)}`);
  }
  const data = body.data ?? body;
  return {
    authId,
    playerId: String(data.id ?? data.playerId ?? ''),
    accessToken: body.access_token,
  };
}

function connectSocket(token) {
  return new Promise(async (resolve, reject) => {
    const socket = io(`${BASE}/socket`, {
      auth: { token },
      transports: ['websocket', 'polling'],
      forceNew: true,
      reconnection: false,
      timeout: 20000,
    });

    try {
      const welcome = await waitForEvent(
        socket,
        'message',
        20000,
        (p) => p?.status === 202 || p?.status === 401,
      );
      if (welcome?.status !== 202) {
        socket.close();
        reject(new Error(`welcome failed: ${JSON.stringify(welcome)}`));
        return;
      }
      // allow room join / presence settle
      await new Promise((r) => setTimeout(r, 500));
      resolve(socket);
    } catch (err) {
      socket.close();
      reject(err);
    }
  });
}

function emitWithAck(socket, event, payload, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Ack timeout for ${event}`)),
      timeoutMs,
    );
    socket.emit(event, payload, (ack) => {
      clearTimeout(timer);
      resolve(ack);
    });
  });
}

async function main() {
  console.log(`Live room-invite smoke @ ${BASE}`);
  console.log(`run=${RUN}\n`);

  const health = await fetch(`${BASE}/health`);
  log('GET /health', health.ok, `status=${health.status}`);
  if (!health.ok) process.exit(1);

  const sender = await guestLogin(`${RUN}-sender`);
  const receiver = await guestLogin(`${RUN}-receiver`);
  log('guest login sender+receiver', true, {
    senderPlayerId: sender.playerId,
    receiverPlayerId: receiver.playerId,
  });

  let sockA;
  let sockB;
  try {
    sockA = await connectSocket(sender.accessToken);
    sockB = await connectSocket(receiver.accessToken);
    log('socket connect both users', true, 'welcome status 202');

    // --- Case 1: send while both online → received ---
    const receivedP = waitForEvent(sockB, 'room:invite:received', 12000);
    const sendMsgP = waitForEvent(
      sockA,
      'message',
      12000,
      (p) =>
        p?.status === 200 ||
        p?.status === 400 ||
        p?.status === 500 ||
        p?.code === 'RECEIVER_OFFLINE',
    );

    const sendPayload = {
      receiver_id: receiver.playerId,
      room_id: '4821',
      mode_type: 1,
      max_players: 5,
      has_password: true,
    };

    let sendAck;
    try {
      sendAck = await emitWithAck(sockA, 'room:invite:send', sendPayload);
    } catch (err) {
      sendAck = { error: String(err.message || err) };
    }

    let sendMsg;
    let received;
    try {
      sendMsg = await sendMsgP;
    } catch (err) {
      sendMsg = { error: String(err.message || err) };
    }

    try {
      received = await receivedP;
    } catch (err) {
      received = { error: String(err.message || err) };
    }

    const sendOk =
      sendAck?.ok === true &&
      sendMsg?.status === 200 &&
      received?.invite?.id &&
      received?.invite?.room_id === '4821' &&
      received?.invite?.mode_type === 1 &&
      received?.invite?.max_players === 5 &&
      received?.invite?.has_password === true &&
      received?.invite?.sender?.id === sender.playerId &&
      typeof received?.message === 'string';

    log('room:invite:send → room:invite:received (both online)', sendOk, {
      sendAck,
      sendMsg,
      received,
    });

    // --- Case 2: respond accept ---
    if (received?.invite?.id) {
      const senderNotifyP = waitForEvent(
        sockA,
        'message',
        12000,
        (p) =>
          p?.status === 200 ||
          p?.status === 201 ||
          p?.status === 400 ||
          p?.status === 500,
      );

      let respondAck;
      try {
        respondAck = await emitWithAck(sockB, 'room:invite:respond', {
          invite_id: received.invite.id,
          accepted: true,
        });
      } catch (err) {
        respondAck = { error: String(err.message || err) };
      }

      let senderNotify;
      try {
        senderNotify = await senderNotifyP;
      } catch (err) {
        senderNotify = { error: String(err.message || err) };
      }

      const acceptOk =
        respondAck?.ok === true &&
        senderNotify?.status === 200 &&
        typeof senderNotify?.message === 'string' &&
        /accepted/i.test(senderNotify.message);

      log('room:invite:respond accepted → sender message', acceptOk, {
        respondAck,
        senderNotify,
      });
    } else {
      log(
        'room:invite:respond accepted → sender message',
        false,
        'skipped: no invite id (send/receive failed or events not deployed)',
      );
    }

    // --- Case 3: offline receiver → RECEIVER_OFFLINE ---
    sockB.close();
    await new Promise((r) => setTimeout(r, 800));

    const offlineMsgP = waitForEvent(
      sockA,
      'message',
      12000,
      (p) =>
        p?.status === 400 ||
        p?.status === 200 ||
        p?.status === 500 ||
        p?.code === 'RECEIVER_OFFLINE',
    );

    let offlineAck;
    try {
      offlineAck = await emitWithAck(sockA, 'room:invite:send', {
        receiver_id: receiver.playerId,
        room_id: '9999',
        mode_type: 2,
        max_players: 4,
        has_password: false,
      });
    } catch (err) {
      offlineAck = { error: String(err.message || err) };
    }

    let offlineMsg;
    try {
      offlineMsg = await offlineMsgP;
    } catch (err) {
      offlineMsg = { error: String(err.message || err) };
    }

    const offlineOk =
      offlineAck?.ok === false &&
      offlineMsg?.status === 400 &&
      (offlineMsg?.code === 'RECEIVER_OFFLINE' ||
        /not online/i.test(String(offlineMsg?.message || '')));

    log('room:invite:send when receiver offline', offlineOk, {
      offlineAck,
      offlineMsg,
    });

    // --- Case 4: reject path (reconnect B, new invite, decline) ---
    sockB = await connectSocket(receiver.accessToken);
    const received2P = waitForEvent(sockB, 'room:invite:received', 12000);
    const send2MsgP = waitForEvent(
      sockA,
      'message',
      12000,
      (p) => p?.status === 200 || p?.status === 400 || p?.status === 500,
    );

    try {
      await emitWithAck(sockA, 'room:invite:send', {
        receiver_id: receiver.playerId,
        room_id: '1111',
        mode_type: 1,
        max_players: 2,
        has_password: false,
      });
    } catch {
      /* ack optional */
    }

    let received2;
    try {
      await send2MsgP;
      received2 = await received2P;
    } catch (err) {
      received2 = { error: String(err.message || err) };
    }

    if (received2?.invite?.id) {
      const rejectNotifyP = waitForEvent(
        sockA,
        'message',
        12000,
        (p) => p?.status === 201 || p?.status === 200 || p?.status === 400,
      );
      const rejectAck = await emitWithAck(sockB, 'room:invite:respond', {
        invite_id: received2.invite.id,
        accepted: false,
      });
      let rejectNotify;
      try {
        rejectNotify = await rejectNotifyP;
      } catch (err) {
        rejectNotify = { error: String(err.message || err) };
      }

      const rejectOk =
        rejectAck?.ok === true &&
        rejectNotify?.status === 201 &&
        /rejected/i.test(String(rejectNotify?.message || ''));

      log('room:invite:respond rejected → sender message', rejectOk, {
        rejectAck,
        rejectNotify,
      });
    } else {
      log(
        'room:invite:respond rejected → sender message',
        false,
        'skipped: second invite not received',
      );
    }
  } catch (err) {
    log('suite error', false, String(err.message || err));
  } finally {
    sockA?.close();
    sockB?.close();
  }

  const passed = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n=== Summary: ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
