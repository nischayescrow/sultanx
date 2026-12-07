/**
 * Probe: target user presence + friend-request delivery on production.
 *
 * Usage:
 *   node scripts/probe-friend-req-delivery.mjs
 *
 * NOTE: Logging in as TARGET rotates their HTTP session.
 * Connecting a TARGET socket will force-disconnect any existing Unity socket
 * for that user (single presence owner). We reconnect briefly only for the
 * delivery test, then disconnect so Unity can reclaim within grace.
 */
import { io } from 'socket.io-client';

const BASE = process.env.SMOKE_BASE || 'http://64.227.171.181:5000';
const TARGET_AUTH_ID = process.env.TARGET_AUTH_ID || 'cbc3a69cbb36f557';
const SENDER_AUTH_ID = `probe-sender-${Date.now()}`;

function waitForEvent(socket, event, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timeout waiting for "${event}" (${timeoutMs}ms)`));
    }, timeoutMs);

    socket.once(event, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

function collectEvents(socket, event, forMs = 3000) {
  const events = [];
  const handler = (payload) => events.push({ at: Date.now(), payload });
  socket.on(event, handler);
  return new Promise((resolve) => {
    setTimeout(() => {
      socket.off(event, handler);
      resolve(events);
    }, forMs);
  });
}

async function guestLogin(auth_id) {
  const res = await fetch(`${BASE}/auth/login/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ auth_id, primaryPlatform: 0 }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      `Guest login failed for ${auth_id}: ${res.status} ${JSON.stringify(body)}`,
    );
  }
  return body;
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

function summarizeLogin(label, login) {
  const data = login.data || {};
  return {
    label,
    user_id: data.id || login.user_id || login.userId || login.id,
    // `data.id` from guest login is playerId (e.g. "9657360045"), not Mongo _id
    player_id: data.id,
    live_status: data.live_status ?? login.live_status,
    first_name: data.first_name,
    keys: Object.keys(login).sort(),
    dataKeys: Object.keys(data).sort(),
  };
}

function decodeJwtPayload(token) {
  const part = token.split('.')[1];
  const json = Buffer.from(part, 'base64url').toString('utf8');
  return JSON.parse(json);
}

async function main() {
  console.log('=== Friend-request / presence probe ===');
  console.log('BASE:', BASE);
  console.log('TARGET_AUTH_ID:', TARGET_AUTH_ID);
  console.log('');

  // Health
  const health = await fetch(`${BASE}/health`).then((r) => r.json());
  console.log('health:', health);

  // 1) Login TARGET via HTTP only — Mongo live_status snapshot (may rotate session)
  console.log('\n--- Step 1: HTTP login as TARGET (session rotate warning) ---');
  const targetLogin = await guestLogin(TARGET_AUTH_ID);
  const targetInfo = summarizeLogin('target', targetLogin);
  const targetJwt = decodeJwtPayload(targetLogin.access_token);
  console.log(JSON.stringify(targetInfo, null, 2));
  console.log('TARGET jwt.user_id (Mongo):', targetJwt.user_id);
  console.log(
    'TARGET access_token present:',
    Boolean(targetLogin.access_token),
  );
  console.log(
    'Mongo live_status (0=OFFLINE,1=ONLINE,2=IN_GAME,3=IN_PRIVATE_ROOM):',
    targetInfo.live_status,
  );

  const targetPlayerId = String(targetInfo.player_id || '');
  const targetUserId = String(targetJwt.user_id || '');

  if (!targetLogin.access_token || !targetPlayerId || !targetUserId) {
    throw new Error(
      `Could not resolve target token/player_id/user_id from login: ${JSON.stringify({ targetInfo, targetJwt })}`,
    );
  }

  // 2) Login fresh SENDER
  console.log('\n--- Step 2: HTTP login as fresh SENDER ---');
  const senderLogin = await guestLogin(SENDER_AUTH_ID);
  const senderInfo = summarizeLogin('sender', senderLogin);
  console.log(JSON.stringify(senderInfo, null, 2));
  if (!senderLogin.access_token) {
    throw new Error('Sender login missing access_token');
  }

  // 3) Connect TARGET socket as receiver listener
  //    This WILL kick any existing Unity socket for TARGET.
  console.log(
    '\n--- Step 3: Connect TARGET socket (kicks existing Unity socket if any) ---',
  );
  const targetSocket = connectSocket(targetLogin.access_token);
  const targetConnectMsg = await waitForEvent(targetSocket, 'message');
  console.log('TARGET connect message:', targetConnectMsg);

  const targetWasAccepted = targetConnectMsg?.status === 202;
  if (!targetWasAccepted) {
    targetSocket.close();
    throw new Error(
      `TARGET socket did not auth (expected 202): ${JSON.stringify(targetConnectMsg)}`,
    );
  }
  console.log(
    'RESULT: TARGET can establish a socket NOW (room user:{mongoId} joined).',
  );
  console.log(
    'NOTE: If Unity was already connected for this user, it was force-disconnected by presence ownership.',
  );

  // Also listen for online snapshot
  const snapshotPromise = waitForEvent(
    targetSocket,
    'friend:online:snapshot',
    5000,
  ).catch((e) => ({ error: e.message }));

  // 4) Connect SENDER
  console.log('\n--- Step 4: Connect SENDER socket ---');
  const senderSocket = connectSocket(senderLogin.access_token);
  const senderConnectMsg = await waitForEvent(senderSocket, 'message');
  console.log('SENDER connect message:', senderConnectMsg);
  if (senderConnectMsg?.status !== 202) {
    targetSocket.close();
    senderSocket.close();
    throw new Error(
      `SENDER socket auth failed: ${JSON.stringify(senderConnectMsg)}`,
    );
  }

  const snapshot = await snapshotPromise;
  console.log('TARGET friend:online:snapshot:', snapshot);

  // 5) Delivery test: sender -> target friend request
  console.log('\n--- Step 5: Send friend:request:send SENDER -> TARGET ---');
  console.log('receiver_id (playerId):', targetPlayerId);

  const receivedPromise = waitForEvent(
    targetSocket,
    'friend:request:received',
    8000,
  );
  const senderAckPromise = waitForEvent(senderSocket, 'message', 8000);

  senderSocket.emit('friend:request:send', {
    receiver_id: String(targetPlayerId),
  });

  const [received, senderAck] = await Promise.allSettled([
    receivedPromise,
    senderAckPromise,
  ]);

  console.log(
    'SENDER ack:',
    senderAck.status,
    senderAck.status === 'fulfilled'
      ? senderAck.value
      : senderAck.reason?.message,
  );
  console.log(
    'TARGET friend:request:received:',
    received.status,
    received.status === 'fulfilled'
      ? received.value
      : received.reason?.message,
  );

  // Extra: collect any more messages briefly
  const extraTarget = await collectEvents(targetSocket, 'message', 1500);
  const extraSender = await collectEvents(senderSocket, 'message', 500);
  if (extraTarget.length) console.log('TARGET extra messages:', extraTarget);
  if (extraSender.length) console.log('SENDER extra messages:', extraSender);

  // Cleanup — leave room so Unity can reconnect within grace
  console.log('\n--- Cleanup: disconnect probe sockets ---');
  senderSocket.close();
  targetSocket.close();

  console.log('\n=== SUMMARY ===');
  console.log({
    base: BASE,
    targetAuthId: TARGET_AUTH_ID,
    targetUserId,
    targetPlayerId,
    mongoLiveStatusAtLogin: targetInfo.live_status,
    targetSocketAuthOk: targetWasAccepted,
    senderAckOk:
      senderAck.status === 'fulfilled' && senderAck.value?.status === 200,
    senderAckPayload:
      senderAck.status === 'fulfilled' ? senderAck.value : null,
    targetReceivedFriendRequest: received.status === 'fulfilled',
    targetReceivedPayload:
      received.status === 'fulfilled' ? received.value : null,
    deliveryFixLikelyDeployed: received.status === 'fulfilled',
  });

  if (received.status !== 'fulfilled') {
    process.exitCode = 2;
    console.error(
      '\nFAIL: Target socket did NOT receive friend:request:received — delivery bug still present or blocked (pending/friends/validation).',
    );
  } else {
    console.log(
      '\nPASS: Room-based friend:request:received delivery works on this server.',
    );
    console.log(
      'If Unity still misses events, likely: Unity not joined/listening, wrong receiver_id (must be playerId), or Unity socket was not connected / kicked.',
    );
  }
}

main().catch((err) => {
  console.error('PROBE FAILED:', err);
  process.exit(1);
});
