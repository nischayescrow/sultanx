/**
 * Live socket test (localhost): friend online message + grace no-rebroadcast.
 * Does not stop the user's server.
 */
import { io } from 'socket.io-client';

const BASE = process.env.API_BASE_URL || 'http://localhost:5000';
const GRACE_MS = Number(process.env.PRESENCE_GRACE_MS || 10_000);
const RUN_ID = Date.now();

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function waitForEvent(socket, event, timeoutMs = 8000, predicate) {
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

function collectEvents(socket, event, durationMs) {
  const items = [];
  const handler = (payload) => items.push({ at: Date.now(), payload });
  socket.on(event, handler);
  return {
    items,
    stop: () => socket.off(event, handler),
    async wait(ms = durationMs) {
      await sleep(ms);
      return items.slice();
    },
  };
}

async function guestLogin(label) {
  const res = await fetch(`${BASE}/auth/login/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ auth_id: `friend-online-${label}-${RUN_ID}` }),
  });
  if (!res.ok) {
    throw new Error(`Guest login ${label} failed: ${res.status} ${await res.text()}`);
  }
  const body = await res.json();
  if (!body?.access_token || !body?.data?.id) {
    throw new Error(`Unexpected login body for ${label}: ${JSON.stringify(body)}`);
  }
  return {
    label,
    token: body.access_token,
    playerId: String(body.data.id),
    firstName: body.data.first_name,
  };
}

function connectSocket(token, label) {
  const socket = io(`${BASE}/socket`, {
    auth: { token },
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    timeout: 10000,
  });
  socket.dataLabel = label;
  return socket;
}

async function connectAndReady(user) {
  const socket = connectSocket(user.token, user.label);
  const msg = await waitForEvent(
    socket,
    'message',
    10000,
    (p) => p?.status === 202,
  );
  if (msg.status !== 202) {
    socket.close();
    throw new Error(`${user.label} expected connect 202, got ${JSON.stringify(msg)}`);
  }
  // Drain initial snapshot
  await waitForEvent(socket, 'friend:online:snapshot', 8000).catch(() => null);
  return socket;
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
  if (!sendAck?.ok) {
    throw new Error(
      `friend send ${a.label}->${b.label} failed: ${JSON.stringify(sendAck)}`,
    );
  }

  const received = await receivedP;
  const requestId = received.request.id;

  const acceptAck = await bSock
    .timeout(8000)
    .emitWithAck('friend:request:accept', { requestId });
  if (!acceptAck?.ok) {
    throw new Error(
      `friend accept ${b.label} failed: ${JSON.stringify(acceptAck)}`,
    );
  }

  // Friendship accept fans out presence deltas; drain briefly.
  await sleep(500);
  console.log(`  friends: ${a.label} <-> ${b.label}`);
}

function isOnlinePopupMessage(payload) {
  if (payload?.status !== 200 || typeof payload?.message !== 'string') {
    return false;
  }
  const m = payload.message.toLowerCase();
  return m.includes('is online') || m.includes('متصل');
}

function isOnlinePresence(payload) {
  return payload?.online === true && payload?.friend?.id;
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

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function main() {
  console.log(`Friend-online live test @ ${BASE}`);
  console.log(`PRESENCE_GRACE_MS=${GRACE_MS}\n`);

  const [userA, userB, userC] = await Promise.all([
    guestLogin('A'),
    guestLogin('B'),
    guestLogin('C'),
  ]);
  console.log('Users:', {
    A: { playerId: userA.playerId, name: userA.firstName },
    B: { playerId: userB.playerId, name: userB.firstName },
    C: { playerId: userC.playerId, name: userC.firstName },
  });

  let sockA = await connectAndReady(userA);
  let sockB = await connectAndReady(userB);
  let sockC = await connectAndReady(userC);

  console.log('\n1) Create friendships A-B, A-C, B-C');
  await makeFriends(userA, sockA, userB, sockB);
  await makeFriends(userA, sockA, userC, sockC);
  await makeFriends(userB, sockB, userC, sockC);

  console.log('\n2) Reset presence (disconnect all, wait grace expiry)');
  await Promise.all([
    disconnectQuiet(sockA),
    disconnectQuiet(sockB),
    disconnectQuiet(sockC),
  ]);
  await sleep(GRACE_MS + 1500);

  console.log('\n3) A+B online, then C connects → A and B should get popup');
  sockA = await connectAndReady(userA);
  sockB = await connectAndReady(userB);
  // Drain A<-B online fanout so it does not pollute C collectors.
  await sleep(1000);

  const aMsg = collectEvents(sockA, 'message', 4000);
  const bMsg = collectEvents(sockB, 'message', 4000);
  const aPres = collectEvents(sockA, 'friend:presence:changed', 4000);
  const bPres = collectEvents(sockB, 'friend:presence:changed', 4000);

  sockC = await connectAndReady(userC);
  await sleep(1500);

  aMsg.stop();
  bMsg.stop();
  aPres.stop();
  bPres.stop();

  const aOnlineMsgs = aMsg.items.filter((e) => isOnlinePopupMessage(e.payload));
  const bOnlineMsgs = bMsg.items.filter((e) => isOnlinePopupMessage(e.payload));
  const aOnlinePres = aPres.items.filter((e) =>
    isOnlinePresence(e.payload) && e.payload.friend.id === userC.playerId,
  );
  const bOnlinePres = bPres.items.filter((e) =>
    isOnlinePresence(e.payload) && e.payload.friend.id === userC.playerId,
  );

  console.log('  A online messages:', aOnlineMsgs.map((e) => e.payload));
  console.log('  B online messages:', bOnlineMsgs.map((e) => e.payload));
  console.log('  A presence online for C:', aOnlinePres.length);
  console.log('  B presence online for C:', bOnlinePres.length);

  assert(aOnlineMsgs.length >= 1, 'A did not receive online message popup for C');
  assert(bOnlineMsgs.length >= 1, 'B did not receive online message popup for C');
  assert(aOnlinePres.length >= 1, 'A did not receive friend:presence:changed online for C');
  assert(bOnlinePres.length >= 1, 'B did not receive friend:presence:changed online for C');
  assert(
    aOnlineMsgs.some((e) => String(e.payload.message).includes(userC.firstName)),
    `A message should include C name "${userC.firstName}"`,
  );
  console.log('PASS: C online broadcast to A and B');

  console.log(
    `\n4) C disconnect + reconnect within grace (${Math.round(GRACE_MS / 1000)}s) → no rebroadcast`,
  );
  const aMsgGrace = collectEvents(sockA, 'message', 5000);
  const bMsgGrace = collectEvents(sockB, 'message', 5000);
  const aPresGrace = collectEvents(sockA, 'friend:presence:changed', 5000);
  const bPresGrace = collectEvents(sockB, 'friend:presence:changed', 5000);

  await disconnectQuiet(sockC);
  await sleep(800); // still inside grace
  sockC = await connectAndReady(userC);
  await sleep(2000);

  aMsgGrace.stop();
  bMsgGrace.stop();
  aPresGrace.stop();
  bPresGrace.stop();

  const aGraceMsgs = aMsgGrace.items.filter((e) => isOnlinePopupMessage(e.payload));
  const bGraceMsgs = bMsgGrace.items.filter((e) => isOnlinePopupMessage(e.payload));
  const aGracePres = aPresGrace.items.filter(
    (e) =>
      isOnlinePresence(e.payload) && e.payload.friend.id === userC.playerId,
  );
  const bGracePres = bPresGrace.items.filter(
    (e) =>
      isOnlinePresence(e.payload) && e.payload.friend.id === userC.playerId,
  );

  console.log('  A grace online messages:', aGraceMsgs.map((e) => e.payload));
  console.log('  B grace online messages:', bGraceMsgs.map((e) => e.payload));
  console.log('  A grace presence online for C:', aGracePres.length);
  console.log('  B grace presence online for C:', bGracePres.length);

  assert(aGraceMsgs.length === 0, 'A incorrectly received online popup during grace reconnect');
  assert(bGraceMsgs.length === 0, 'B incorrectly received online popup during grace reconnect');
  assert(
    aGracePres.length === 0,
    'A incorrectly received presence online during grace reconnect',
  );
  assert(
    bGracePres.length === 0,
    'B incorrectly received presence online during grace reconnect',
  );
  console.log('PASS: grace reconnect did not rebroadcast');

  console.log(
    `\n5) C disconnect, wait grace finalize, reconnect → A/B get popup again`,
  );
  const aOfflineC = waitForEvent(
    sockA,
    'friend:presence:changed',
    GRACE_MS + 8000,
    (p) => p?.online === false && p?.friend?.id === userC.playerId,
  );
  await disconnectQuiet(sockC);
  await aOfflineC;
  console.log('  A received C offline after grace finalize');
  await sleep(500);

  const aMsgAfter = collectEvents(sockA, 'message', 4000);
  const bMsgAfter = collectEvents(sockB, 'message', 4000);
  const aPresAfter = collectEvents(sockA, 'friend:presence:changed', 4000);
  const bPresAfter = collectEvents(sockB, 'friend:presence:changed', 4000);

  sockC = await connectAndReady(userC);
  await sleep(1500);

  aMsgAfter.stop();
  bMsgAfter.stop();
  aPresAfter.stop();
  bPresAfter.stop();

  const aAfterMsgs = aMsgAfter.items.filter((e) => isOnlinePopupMessage(e.payload));
  const bAfterMsgs = bMsgAfter.items.filter((e) => isOnlinePopupMessage(e.payload));
  const aAfterPres = aPresAfter.items.filter(
    (e) =>
      isOnlinePresence(e.payload) && e.payload.friend.id === userC.playerId,
  );
  const bAfterPres = bPresAfter.items.filter(
    (e) =>
      isOnlinePresence(e.payload) && e.payload.friend.id === userC.playerId,
  );

  console.log('  A after-grace online messages:', aAfterMsgs.map((e) => e.payload));
  console.log('  B after-grace online messages:', bAfterMsgs.map((e) => e.payload));

  assert(aAfterMsgs.length >= 1, 'A did not receive online popup after grace expiry');
  assert(bAfterMsgs.length >= 1, 'B did not receive online popup after grace expiry');
  assert(aAfterPres.length >= 1, 'A did not receive presence online after grace expiry');
  assert(bAfterPres.length >= 1, 'B did not receive presence online after grace expiry');
  console.log('PASS: post-grace reconnect broadcasts again');

  console.log('\n6) B reconnects while A+C online → A and C get B online popup');
  const aOfflineWait = waitForEvent(
    sockA,
    'friend:presence:changed',
    GRACE_MS + 8000,
    (p) => p?.online === false && p?.friend?.id === userB.playerId,
  );
  await disconnectQuiet(sockB);
  await aOfflineWait;
  console.log('  A received B offline after grace finalize');
  await sleep(500);

  const aMsgB = collectEvents(sockA, 'message', 5000);
  const cMsgB = collectEvents(sockC, 'message', 5000);
  const aPresB = collectEvents(sockA, 'friend:presence:changed', 5000);
  const cPresB = collectEvents(sockC, 'friend:presence:changed', 5000);

  sockB = await connectAndReady(userB);
  await sleep(2000);
  aMsgB.stop();
  cMsgB.stop();
  aPresB.stop();
  cPresB.stop();

  const aGotB = aMsgB.items.filter((e) => isOnlinePopupMessage(e.payload));
  const cGotB = cMsgB.items.filter((e) => isOnlinePopupMessage(e.payload));
  const aPresGotB = aPresB.items.filter(
    (e) => isOnlinePresence(e.payload) && e.payload.friend.id === userB.playerId,
  );
  const cPresGotB = cPresB.items.filter(
    (e) => isOnlinePresence(e.payload) && e.payload.friend.id === userB.playerId,
  );
  console.log('  A got B online msgs:', aGotB.map((e) => e.payload));
  console.log('  C got B online msgs:', cGotB.map((e) => e.payload));
  console.log('  A presence online for B:', aPresGotB.length);
  console.log('  C presence online for B:', cPresGotB.length);

  assert(aGotB.length >= 1, 'A did not receive online popup when B came online');
  assert(cGotB.length >= 1, 'C did not receive online popup when B came online');
  assert(aPresGotB.length >= 1, 'A did not receive presence online when B came online');
  assert(cPresGotB.length >= 1, 'C did not receive presence online when B came online');
  console.log('PASS: both friends receive the online popup');

  await Promise.all([
    disconnectQuiet(sockA),
    disconnectQuiet(sockB),
    disconnectQuiet(sockC),
  ]);

  console.log('\nALL FRIEND-ONLINE LIVE CHECKS PASSED');
}

main().catch((err) => {
  console.error('\nFRIEND-ONLINE LIVE TEST FAILED:', err.message || err);
  process.exit(1);
});
