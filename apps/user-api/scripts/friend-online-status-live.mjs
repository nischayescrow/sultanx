/**
 * Live test: friend with live_status != ONLINE still receives "is online" message.
 */
import { io } from 'socket.io-client';

const BASE = process.env.API_BASE_URL || 'http://localhost:5000';
const GRACE_MS = Number(process.env.PRESENCE_GRACE_MS || 10_000);
const RUN_ID = Date.now();

const STATUSES = [
  { name: 'IN_GAME', value: 2 },
  { name: 'IN_PRIVATE_ROOM', value: 3 },
  { name: 'IN_ROOM', value: 4 },
];

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function waitForEvent(socket, event, timeoutMs = 10000, predicate) {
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

function collectEvents(socket, event) {
  const items = [];
  const handler = (payload) => items.push(payload);
  socket.on(event, handler);
  return {
    items,
    stop: () => socket.off(event, handler),
  };
}

async function guestLogin(label) {
  const res = await fetch(`${BASE}/auth/login/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ auth_id: `status-online-${label}-${RUN_ID}` }),
  });
  if (!res.ok) throw new Error(`login ${label}: ${res.status}`);
  const body = await res.json();
  return {
    label,
    token: body.access_token,
    playerId: String(body.data.id),
    firstName: body.data.first_name,
  };
}

function connectSocket(token) {
  return io(`${BASE}/socket`, {
    auth: { token },
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    timeout: 10000,
  });
}

async function connectAndReady(user) {
  const socket = connectSocket(user.token);
  await waitForEvent(socket, 'message', 10000, (p) => p?.status === 202);
  await waitForEvent(socket, 'friend:online:snapshot', 8000).catch(() => null);
  await sleep(300);
  return socket;
}

async function disconnectQuiet(socket) {
  if (!socket?.connected) return;
  await new Promise((resolve) => {
    const t = setTimeout(resolve, 3000);
    socket.once('disconnect', () => {
      clearTimeout(t);
      resolve();
    });
    socket.disconnect();
  });
}

async function makeFriends(a, aSock, b, bSock) {
  const receivedP = waitForEvent(
    bSock,
    'friend:request:received',
    10000,
    (p) => p?.request?.id,
  );
  const sendAck = await aSock
    .timeout(8000)
    .emitWithAck('friend:request:send', { receiver_id: b.playerId });
  if (!sendAck?.ok) throw new Error(`send failed ${JSON.stringify(sendAck)}`);
  const received = await receivedP;
  const acceptAck = await bSock
    .timeout(8000)
    .emitWithAck('friend:request:accept', { requestId: received.request.id });
  if (!acceptAck?.ok) {
    throw new Error(`accept failed ${JSON.stringify(acceptAck)}`);
  }
  await sleep(400);
}

function isOnlinePopup(payload, friendFirstName) {
  return (
    payload?.status === 200 &&
    typeof payload?.message === 'string' &&
    payload.message.toLowerCase().includes('is online') &&
    payload.message.includes(friendFirstName)
  );
}

async function main() {
  console.log(`Status-gated online message test @ ${BASE}\n`);

  const [userA, userB] = await Promise.all([guestLogin('A'), guestLogin('B')]);
  console.log('Users', {
    A: userA.playerId,
    B: userB.playerId,
    Aname: userA.firstName,
    Bname: userB.firstName,
  });

  let sockA = await connectAndReady(userA);
  let sockB = await connectAndReady(userB);
  await makeFriends(userA, sockA, userB, sockB);

  await Promise.all([disconnectQuiet(sockA), disconnectQuiet(sockB)]);
  await sleep(GRACE_MS + 2000);

  sockB = await connectAndReady(userB);
  const results = [];

  for (const status of STATUSES) {
    console.log(`\n=== Recipient live_status=${status.name} (${status.value}) ===`);

    const setAck = await sockB
      .timeout(8000)
      .emitWithAck('player:status:set', { live_status: status.value });
    if (!setAck?.ok) {
      throw new Error(`status set failed: ${JSON.stringify(setAck)}`);
    }
    console.log(`  B set to ${status.name}`);

    const msgs = collectEvents(sockB, 'message');
    const pres = collectEvents(sockB, 'friend:presence:changed');

    sockA = await connectAndReady(userA);
    await sleep(1500);
    msgs.stop();
    pres.stop();

    const gotMsg = msgs.items.filter((p) => isOnlinePopup(p, userA.firstName));
    const gotPres = pres.items.filter(
      (p) => p?.online === true && p?.friend?.id === userA.playerId,
    );

    console.log('  B messages:', gotMsg);
    console.log('  B presence online for A:', gotPres.length);

    const pass = gotMsg.length >= 1 && gotPres.length >= 1;
    results.push({
      status: status.name,
      pass,
      gotMsg: gotMsg.length,
      gotPres: gotPres.length,
    });
    console.log(
      pass
        ? '  PASS: received while non-ONLINE status'
        : '  FAIL: did not receive',
    );

    const offline = waitForEvent(
      sockB,
      'friend:presence:changed',
      GRACE_MS + 8000,
      (p) => p?.online === false && p?.friend?.id === userA.playerId,
    );
    await disconnectQuiet(sockA);
    await offline;
    await sleep(400);
  }

  await disconnectQuiet(sockB);

  console.log('\n===== SUMMARY =====');
  for (const r of results) {
    console.log(
      `${r.pass ? 'PASS' : 'FAIL'} ${r.status}: message=${r.gotMsg} presence=${r.gotPres}`,
    );
  }

  if (results.some((r) => !r.pass)) process.exit(1);
  console.log('\nALL STATUS CASES RECEIVED ONLINE MESSAGE');
}

main().catch((err) => {
  console.error('TEST FAILED:', err.message || err);
  process.exit(1);
});
