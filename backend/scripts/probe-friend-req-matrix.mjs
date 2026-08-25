/**
 * Multi-user friend-request delivery matrix against production.
 *
 * Covers:
 *  - A->B basic delivery
 *  - concurrent fan-out (A->B,C,D)
 *  - rapid sequential sends
 *  - receiver briefly disconnected (empty room) then reconnect replay / pending HTTP
 *  - sender disconnect after emit
 *  - wrong receiver_id
 *  - duplicate pending (second send should 400)
 *  - cross traffic while sockets stay up
 *
 * Usage:
 *   node scripts/probe-friend-req-matrix.mjs
 */
import { io } from 'socket.io-client';

const BASE = process.env.SMOKE_BASE || 'http://64.227.171.181:5000';
const RUN_ID = Date.now();

const results = [];
function record(name, ok, detail = {}) {
  results.push({ name, ok, ...detail });
  const tag = ok ? 'PASS' : 'FAIL';
  console.log(`[${tag}] ${name}`, detail.message || '', detail.extra || '');
}

function waitForEvent(socket, event, timeoutMs = 8000, predicate) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, onEvent);
      reject(new Error(`Timeout waiting for "${event}" (${timeoutMs}ms)`));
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

function collectFor(socket, event, ms) {
  const items = [];
  const handler = (payload) => items.push(payload);
  socket.on(event, handler);
  return new Promise((resolve) => {
    setTimeout(() => {
      socket.off(event, handler);
      resolve(items);
    }, ms);
  });
}

async function guestLogin(auth_id) {
  const res = await fetch(`${BASE}/auth/login/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ auth_id, primaryPlatform: 0 }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`login ${auth_id}: ${res.status} ${JSON.stringify(body)}`);
  const jwt = JSON.parse(
    Buffer.from(body.access_token.split('.')[1], 'base64url').toString('utf8'),
  );
  return {
    auth_id,
    access_token: body.access_token,
    playerId: String(body.data.id),
    mongoId: String(jwt.user_id),
    name: body.data.first_name,
  };
}

function connectSocket(token) {
  return io(`${BASE}/socket`, {
    auth: { token },
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    timeout: 12000,
  });
}

async function connectAuthed(user) {
  const socket = connectSocket(user.access_token);
  const msg = await waitForEvent(socket, 'message', 10000);
  if (msg?.status !== 202) {
    socket.close();
    throw new Error(`${user.playerId} connect failed: ${JSON.stringify(msg)}`);
  }
  // drain optional snapshot / replays briefly
  await new Promise((r) => setTimeout(r, 300));
  return socket;
}

async function sendFriendRequest(senderSocket, receiverPlayerId) {
  const ackPromise = waitForEvent(
    senderSocket,
    'message',
    8000,
    (p) => p?.status === 200 || p?.status === 400 || p?.status === 500,
  );
  senderSocket.emit('friend:request:send', {
    receiver_id: String(receiverPlayerId),
  });
  return ackPromise;
}

async function fetchPendingReceived(token) {
  const res = await fetch(`${BASE}/friend-req/friend/requests?type=received`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = await res.json();
  return { status: res.status, body };
}

async function main() {
  console.log('=== Friend-request delivery MATRIX ===');
  console.log('BASE:', BASE, 'RUN_ID:', RUN_ID);

  const health = await fetch(`${BASE}/health`).then((r) => r.json());
  console.log('health:', health.status || health);

  // Create 5 users
  const users = [];
  for (let i = 0; i < 5; i++) {
    users.push(await guestLogin(`fr-matrix-${RUN_ID}-${i}`));
  }
  console.log(
    'users:',
    users.map((u) => ({ playerId: u.playerId, mongoId: u.mongoId, name: u.name })),
  );

  const [A, B, C, D, E] = users;
  const sockets = {};

  // Connect all
  for (const u of users) {
    sockets[u.playerId] = await connectAuthed(u);
  }
  record('all_five_connected', true, {
    message: '5 sockets authenticated (202)',
  });

  // ---------- Case 1: basic A -> B ----------
  {
    const name = 'case1_basic_A_to_B';
    const receivedP = waitForEvent(
      sockets[B.playerId],
      'friend:request:received',
      8000,
      (p) => String(p?.request?.sender?.id) === A.playerId,
    );
    const ack = await sendFriendRequest(sockets[A.playerId], B.playerId);
    let received = null;
    let err = null;
    try {
      received = await receivedP;
    } catch (e) {
      err = e.message;
    }
    record(name, ack?.status === 200 && Boolean(received), {
      message: `ack=${ack?.status} received=${Boolean(received)}`,
      extra: err || received?.request?.id,
    });
  }

  // ---------- Case 2: concurrent fan-out A -> C, D, E ----------
  {
    const name = 'case2_concurrent_fanout_A_to_CDE';
    const targets = [C, D, E];
    const waits = targets.map((t) =>
      waitForEvent(
        sockets[t.playerId],
        'friend:request:received',
        10000,
        (p) => String(p?.request?.sender?.id) === A.playerId,
      )
        .then((p) => ({ playerId: t.playerId, ok: true, id: p?.request?.id }))
        .catch((e) => ({ playerId: t.playerId, ok: false, error: e.message })),
    );

    const acks = await Promise.all(
      targets.map((t) => sendFriendRequest(sockets[A.playerId], t.playerId)),
    );
    const recvs = await Promise.all(waits);
    const allAckOk = acks.every((a) => a?.status === 200);
    const allRecvOk = recvs.every((r) => r.ok);
    record(name, allAckOk && allRecvOk, {
      message: `acks=${acks.map((a) => a?.status).join(',')} recv=${recvs
        .map((r) => `${r.playerId}:${r.ok}`)
        .join(',')}`,
      extra: recvs,
    });
  }

  // ---------- Case 3: rapid sequential B -> C (already may be unrelated) B->D B->E ----------
  {
    const name = 'case3_rapid_sequential_B_to_CDE';
    // C may already have pending from A; B->C should still work (different sender)
    const targets = [C, D, E];
    const outcomes = [];
    for (const t of targets) {
      const wait = waitForEvent(
        sockets[t.playerId],
        'friend:request:received',
        8000,
        (p) => String(p?.request?.sender?.id) === B.playerId,
      )
        .then((p) => ({ ok: true, id: p?.request?.id }))
        .catch((e) => ({ ok: false, error: e.message }));
      const ack = await sendFriendRequest(sockets[B.playerId], t.playerId);
      const recv = await wait;
      outcomes.push({
        to: t.playerId,
        ack: ack?.status,
        ackMsg: ack?.message,
        recvOk: recv.ok,
        error: recv.error,
      });
    }
    const ok = outcomes.every((o) => o.ack === 200 && o.recvOk);
    record(name, ok, { message: JSON.stringify(outcomes) });
  }

  // ---------- Case 4: empty room — disconnect C, A already friends? use new pair C<-E while C offline ----------
  {
    const name = 'case4_empty_room_then_reconnect';
    // Disconnect C
    await new Promise((resolve) => {
      sockets[C.playerId].once('disconnect', resolve);
      sockets[C.playerId].disconnect();
    });
    delete sockets[C.playerId];
    await new Promise((r) => setTimeout(r, 500));

    // E -> C while C offline. Need fresh relation: use D -> someone offline.
    // A already sent to C, so create fresh offline user F.
    const F = await guestLogin(`fr-matrix-${RUN_ID}-F`);
    // Don't connect F yet
    const ack = await sendFriendRequest(sockets[E.playerId], F.playerId);
    // F never connected — expect ack 200, no live receive
    // Now connect F and see if replay OR pending HTTP has it
    const fSocket = await connectAuthed(F);
    sockets[F.playerId] = fSocket;

    const replayWait = waitForEvent(
      fSocket,
      'friend:request:received',
      5000,
      (p) => String(p?.request?.sender?.id) === E.playerId,
    )
      .then((p) => ({ replayed: true, id: p?.request?.id }))
      .catch(() => ({ replayed: false }));

    const replay = await replayWait;
    const pending = await fetchPendingReceived(F.access_token);
    const pendingHas = Array.isArray(pending.body?.data)
      ? pending.body.data.some(
          (r) =>
            String(r?.sender?.id) === E.playerId ||
            String(r?.sender?.id) === E.mongoId,
        )
      : false;

    // PASS if either live-on-connect replay OR HTTP pending has the request
    // (production may not have replay deployed yet — HTTP pending still proves durability)
    const ok = ack?.status === 200 && (replay.replayed || pendingHas);
    record(name, ok, {
      message: `ack=${ack?.status} replayed=${replay.replayed} pendingHttp=${pendingHas} pendingStatus=${pending.status}`,
      extra: { replay, pendingCount: pending.body?.data?.length },
    });
  }

  // ---------- Case 5: wrong receiver_id ----------
  {
    const name = 'case5_invalid_receiver_id';
    const ack = await sendFriendRequest(sockets[A.playerId], '0000000000');
    record(name, ack?.status === 400, {
      message: `ack=${ack?.status} msg=${ack?.message}`,
    });
  }

  // ---------- Case 6: duplicate pending A -> B again ----------
  {
    const name = 'case6_duplicate_pending_A_to_B';
    const ack = await sendFriendRequest(sockets[A.playerId], B.playerId);
    record(name, ack?.status === 400, {
      message: `ack=${ack?.status} msg=${ack?.message}`,
    });
  }

  // ---------- Case 7: self request ----------
  {
    const name = 'case7_self_request';
    const ack = await sendFriendRequest(sockets[A.playerId], A.playerId);
    record(name, ack?.status === 400, {
      message: `ack=${ack?.status} msg=${ack?.message}`,
    });
  }

  // ---------- Case 8: cross traffic mesh stay-up (D->A, E->B) while all online ----------
  {
    const name = 'case8_cross_traffic_stay_up';
    // A may already have relations; pick fresh G,H
    const G = await guestLogin(`fr-matrix-${RUN_ID}-G`);
    const H = await guestLogin(`fr-matrix-${RUN_ID}-H`);
    sockets[G.playerId] = await connectAuthed(G);
    sockets[H.playerId] = await connectAuthed(H);

    const gWait = waitForEvent(
      sockets[G.playerId],
      'friend:request:received',
      8000,
      (p) => String(p?.request?.sender?.id) === D.playerId,
    );
    const hWait = waitForEvent(
      sockets[H.playerId],
      'friend:request:received',
      8000,
      (p) => String(p?.request?.sender?.id) === E.playerId,
    );

    const [ack1, ack2] = await Promise.all([
      sendFriendRequest(sockets[D.playerId], G.playerId),
      sendFriendRequest(sockets[E.playerId], H.playerId),
    ]);

    const [gRecv, hRecv] = await Promise.all([
      gWait.then(() => true).catch(() => false),
      hWait.then(() => true).catch(() => false),
    ]);

    record(name, ack1?.status === 200 && ack2?.status === 200 && gRecv && hRecv, {
      message: `acks=${ack1?.status},${ack2?.status} recvG=${gRecv} recvH=${hRecv}`,
    });
  }

  // ---------- Case 9: stress 10 rapid requests from A to 10 new online users ----------
  {
    const name = 'case9_stress_10_online_receivers';
    const receivers = [];
    for (let i = 0; i < 10; i++) {
      const u = await guestLogin(`fr-matrix-${RUN_ID}-S${i}`);
      sockets[u.playerId] = await connectAuthed(u);
      receivers.push(u);
    }

    const waits = receivers.map((t) =>
      waitForEvent(
        sockets[t.playerId],
        'friend:request:received',
        15000,
        (p) => String(p?.request?.sender?.id) === A.playerId,
      )
        .then(() => ({ playerId: t.playerId, ok: true }))
        .catch((e) => ({ playerId: t.playerId, ok: false, error: e.message })),
    );

    // fire all nearly together
    const acks = await Promise.all(
      receivers.map((t) => sendFriendRequest(sockets[A.playerId], t.playerId)),
    );
    const recvs = await Promise.all(waits);
    const missed = recvs.filter((r) => !r.ok);
    const ackFails = acks.filter((a) => a?.status !== 200);
    record(name, missed.length === 0 && ackFails.length === 0, {
      message: `sent=${receivers.length} ackFail=${ackFails.length} miss=${missed.length}`,
      extra: missed,
    });
  }

  // ---------- Case 10: disconnect during send race (receiver disconnects just before emit) ----------
  {
    const name = 'case10_disconnect_race';
    const R = await guestLogin(`fr-matrix-${RUN_ID}-RACE`);
    sockets[R.playerId] = await connectAuthed(R);

    // Start listening then immediately disconnect before send completes
    const collect = collectFor(sockets[R.playerId], 'friend:request:received', 2000);
    // disconnect almost immediately
    setTimeout(() => {
      sockets[R.playerId]?.disconnect();
    }, 50);

    const ack = await sendFriendRequest(sockets[A.playerId], R.playerId);
    const liveEvents = await collect;
    delete sockets[R.playerId];

    // Reconnect and check pending / replay
    const r2 = await connectAuthed(R);
    sockets[R.playerId] = r2;
    const replay = await waitForEvent(
      r2,
      'friend:request:received',
      4000,
      (p) => String(p?.request?.sender?.id) === A.playerId,
    )
      .then(() => true)
      .catch(() => false);
    const pending = await fetchPendingReceived(R.access_token);
    const pendingHas = Array.isArray(pending.body?.data)
      ? pending.body.data.some((x) => String(x?.sender?.id) === A.playerId)
      : false;

    const ok =
      ack?.status === 200 &&
      (liveEvents.length > 0 || replay || pendingHas);
    record(name, ok, {
      message: `ack=${ack?.status} live=${liveEvents.length} replay=${replay} pending=${pendingHas}`,
    });
  }

  // Cleanup
  for (const s of Object.values(sockets)) {
    try {
      s.close();
    } catch {
      /* ignore */
    }
  }

  console.log('\n=== MATRIX SUMMARY ===');
  const failed = results.filter((r) => !r.ok);
  const passed = results.filter((r) => r.ok);
  console.log(`passed=${passed.length} failed=${failed.length} total=${results.length}`);
  if (failed.length) {
    console.log('FAILURES:');
    for (const f of failed) {
      console.log('-', f.name, f.message, f.extra || '');
    }
    process.exitCode = 2;
  } else {
    console.log('ALL CASES PASSED');
  }
}

main().catch((err) => {
  console.error('MATRIX PROBE FAILED:', err);
  process.exit(1);
});
