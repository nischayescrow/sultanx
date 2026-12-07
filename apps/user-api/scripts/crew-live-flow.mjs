/**
 * Live crew flow. Run only when asked to hit the live host:
 *   node scripts/crew-live-flow.mjs
 */
import { io } from 'socket.io-client';
import { mkdirSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const BASE = (
  process.env.API_BASE_URL || 'http://64.227.171.181:5000'
).replace(/\/$/, '');
const STAMP = Date.now().toString(36);
const results = [];
const sockets = [];

function record(name, pass, detail) {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  ${detail}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function login(authId) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const res = await fetch(`${BASE}/auth/login/guest`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ auth_id: authId, primaryPlatform: 0 }),
    });
    const body = await res.json().catch(() => ({}));
    if (res.status === 429) {
      await sleep(4000);
      continue;
    }
    if (!res.ok || !body.access_token) {
      throw new Error(`login ${res.status} ${JSON.stringify(body).slice(0, 180)}`);
    }
    return { token: body.access_token, playerId: String(body.data.id) };
  }
  throw new Error(`login throttled ${authId}`);
}

async function api(token, method, path, body, { json = true } = {}) {
  const headers = { authorization: `Bearer ${token}` };
  if (json && body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = { raw: text.slice(0, 240) };
  }
  return { status: res.status, json: parsed };
}

function connect(token) {
  const socket = io(`${BASE}/socket`, {
    auth: { token },
    transports: ['websocket'],
    reconnection: false,
    timeout: 15000,
  });
  sockets.push(socket);
  const bags = {
    joinRequested: [],
    inviteReceived: [],
    friendReceived: [],
    snapshots: [],
  };
  socket.on('crew:join:requested', (payload) => bags.joinRequested.push(payload));
  socket.on('crew:invite:received', (payload) => bags.inviteReceived.push(payload));
  socket.on('friend:request:received', (payload) => bags.friendReceived.push(payload));
  socket.on('crew:members:snapshot', (payload) => bags.snapshots.push(payload));
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('socket timeout')), 15000);
    socket.on('connect', () => {
      clearTimeout(timer);
      resolve();
    });
    socket.on('connect_error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
  return { socket, ...bags, ready };
}

function emit(socket, event, payload) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ timeout: true }), 12000);
    const done = (err, ack) => {
      clearTimeout(timer);
      if (err) resolve({ timeout: true });
      else resolve(ack ?? { ok: true });
    };
    if (payload === undefined) socket.timeout(10000).emit(event, done);
    else socket.timeout(10000).emit(event, payload, done);
  });
}

async function waitFor(list, ms = 8000, minLength = 1) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (list.length >= minLength) return list.at(-1);
    await sleep(150);
  }
  return null;
}

async function main() {
  const tag = STAMP.slice(-4).toUpperCase().replace(/[^A-Z0-9]/g, 'A').padEnd(4, 'A');
  const crewName = `Live ${tag}`;
  const privateTag = `${tag.slice(0, 3)}P`;
  let publicId = null;
  let privateId = null;
  let leaderToken = null;
  let rejectorToken = null;

  try {
    const leader = await login(`crewflow-${STAMP}-leader`);
    await sleep(3200);
    const joiner = await login(`crewflow-${STAMP}-joiner`);
    await sleep(3200);
    const invitee = await login(`crewflow-${STAMP}-invitee`);
    await sleep(3200);
    const rejector = await login(`crewflow-${STAMP}-rejector`);
    leaderToken = leader.token;
    rejectorToken = rejector.token;

    const leaderConn = connect(leader.token);
    const joinerConn = connect(joiner.token);
    const inviteeConn = connect(invitee.token);
    const rejectorConn = connect(rejector.token);
    await Promise.all([
      leaderConn.ready,
      joinerConn.ready,
      inviteeConn.ready,
      rejectorConn.ready,
    ]);
    record('sockets', true, '4 guests connected');

    const unauth = await fetch(`${BASE}/crew/emblems`);
    record('GET /crew/emblems no token', unauth.status === 401, `status ${unauth.status}`);

    const emblems = await api(leader.token, 'GET', '/crew/emblems');
    record(
      'GET /crew/emblems',
      emblems.status === 200 && emblems.json?.data?.emblemIds?.includes(1),
      `status ${emblems.status}`,
    );

    const created = await api(leader.token, 'POST', '/crew', {
      name: crewName,
      tag,
      emblemId: 1,
      visibility: 0,
    });
    publicId = created.json?.data?.id ?? null;
    const crewCode = created.json?.data?.crewCode;
    record(
      'POST /crew',
      created.status === 201 && created.json?.data?.myRole === 0,
      `status ${created.status} id ${publicId} code ${crewCode}`,
    );

    const duplicate = await api(joiner.token, 'POST', '/crew', {
      name: crewName,
      tag: 'ZZZ9',
      emblemId: 1,
      visibility: 0,
    });
    record('duplicate name', duplicate.status === 400, `status ${duplicate.status}`);

    const detail = await api(leader.token, 'GET', `/crew/${publicId}`);
    const detailOk =
      detail.status === 200 &&
      typeof detail.json?.data?.score === 'number' &&
      Array.isArray(detail.json?.data?.contributors) &&
      detail.json?.data?.members?.length === 1;
    record('GET /crew/:id', detailOk, `status ${detail.status} members ${detail.json?.data?.members?.length}`);

    const board = await api(leader.token, 'GET', '/crew/leaderboard');
    const season = board.json?.data?.season;
    const mine = board.json?.data?.rows?.find((row) => row.id === publicId);
    record(
      'GET /crew/leaderboard',
      board.status === 200 &&
        typeof season?.seasonId === 'number' &&
        typeof season?.endDate === 'string' &&
        mine?.isMine === true,
      `status ${board.status} seasonId ${season?.seasonId} isMine ${mine?.isMine}`,
    );

    const found = await api(joiner.token, 'GET', `/crew/search?q=${encodeURIComponent(tag)}`);
    record(
      'GET /crew/search public',
      found.status === 200 && found.json?.data?.rows?.some((row) => row.id === publicId),
      `status ${found.status} rows ${found.json?.data?.rows?.length}`,
    );

    const joinAck = await emit(joinerConn.socket, 'crew:join:request', { crewId: publicId });
    const requested = await waitFor(leaderConn.joinRequested);
    record(
      'crew:join:request',
      joinAck?.ok === true && joinAck?.status === 200 && !!requested?.requestId,
      `ack ${JSON.stringify(joinAck)} requestId ${requested?.requestId}`,
    );

    const joinList = await api(leader.token, 'GET', '/crew/join-requests');
    const row = joinList.json?.data?.requests?.[0];
    record(
      'GET /crew/join-requests leader',
      joinList.status === 200 &&
        row?.playerId === joiner.playerId &&
        typeof row?.equipped_avatarFrame === 'number' &&
        typeof row?.rank_id === 'number' &&
        row?.player === undefined,
      `status ${joinList.status} playerId ${row?.playerId}`,
    );

    const blocked = await api(invitee.token, 'GET', '/crew/join-requests');
    record('GET /crew/join-requests non-staff', blocked.status === 403, `status ${blocked.status}`);

    const acceptAck = await emit(leaderConn.socket, 'crew:join:respond', {
      requestId: requested?.requestId,
      accept: true,
    });
    const afterJoin = await api(leader.token, 'GET', `/crew/${publicId}`);
    record(
      'crew:join:respond accept',
      acceptAck?.ok === true && afterJoin.json?.data?.memberCount === 2,
      `ack ${JSON.stringify(acceptAck)} members ${afterJoin.json?.data?.memberCount}`,
    );

    const memberList = await api(joiner.token, 'GET', '/crew/join-requests');
    record('member cannot list requests', memberList.status === 403, `status ${memberList.status}`);

    const beforeReject = leaderConn.joinRequested.length;
    const rejectJoinAck = await emit(rejectorConn.socket, 'crew:join:request', {
      crewId: publicId,
    });
    const rejectRequested = await waitFor(leaderConn.joinRequested, 8000, beforeReject + 1);
    const rejectAck = await emit(leaderConn.socket, 'crew:join:respond', {
      requestId: rejectRequested?.requestId,
      accept: false,
    });
    record(
      'crew:join:respond reject',
      rejectJoinAck?.ok === true && rejectAck?.ok === true && rejectAck?.status === 200,
      `join ${JSON.stringify(rejectJoinAck)} reject ${JSON.stringify(rejectAck)}`,
    );

    const friendAck = await emit(leaderConn.socket, 'friend:request:send', {
      receiver_id: invitee.playerId,
    });
    const friendReq = await waitFor(inviteeConn.friendReceived);
    const friendAccept = await emit(inviteeConn.socket, 'friend:request:accept', {
      requestId: friendReq?.request?.id,
    });
    record(
      'friend then invite target',
      friendAck?.ok === true && friendAccept?.ok === true,
      `send ${JSON.stringify(friendAck)} accept ${JSON.stringify(friendAccept)}`,
    );

    const targets = await api(leader.token, 'GET', '/crew/invite-targets?tab=friends');
    const inviteRow = targets.json?.data?.find((item) => item.playerId === invitee.playerId);
    record(
      'GET /crew/invite-targets friends',
      targets.status === 200 && inviteRow?.inviteState === 0,
      `status ${targets.status} state ${inviteRow?.inviteState}`,
    );

    const recent = await api(leader.token, 'GET', '/crew/invite-targets?tab=recent');
    record(
      'GET /crew/invite-targets recent',
      recent.status === 200 && Array.isArray(recent.json?.data),
      `status ${recent.status} count ${recent.json?.data?.length}`,
    );

    const emptyInbox = await api(invitee.token, 'GET', '/crew/invites/received');
    record(
      'GET /crew/invites/received empty',
      emptyInbox.status === 200 && Array.isArray(emptyInbox.json?.data) && emptyInbox.json.data.length === 0,
      `status ${emptyInbox.status}`,
    );

    const inviteAck = await emit(leaderConn.socket, 'crew:invite:send', {
      playerId: invitee.playerId,
    });
    const invited = await waitFor(inviteeConn.inviteReceived);
    const inbox = await api(invitee.token, 'GET', '/crew/invites/received');
    const inboxRow = inbox.json?.data?.[0];
    record(
      'crew:invite:send and received list',
      inviteAck?.ok === true &&
        inbox.status === 200 &&
        inboxRow?.id === invited?.invitationId &&
        inboxRow?.status === undefined &&
        inboxRow?.crewCode === crewCode,
      `ack ${JSON.stringify(inviteAck)} id ${inboxRow?.id}`,
    );

    const inviteAccept = await emit(inviteeConn.socket, 'crew:invite:respond', {
      requestId: invited?.invitationId,
      accept: true,
    });
    const afterInvite = await api(leader.token, 'GET', '/crew/invite-targets?tab=friends');
    const inCrew = afterInvite.json?.data?.find((item) => item.playerId === invitee.playerId);
    record(
      'crew:invite:respond accept',
      inviteAccept?.ok === true && inCrew?.inviteState === 2 && inCrew?.crewTag === tag,
      `ack ${JSON.stringify(inviteAccept)} state ${inCrew?.inviteState} tag ${inCrew?.crewTag}`,
    );

    const renamed = `Rn ${tag}`;
    const patched = await api(leader.token, 'PATCH', `/crew/${publicId}`, { name: renamed });
    record('PATCH rename', patched.status === 200 && typeof patched.json?.message === 'string', `status ${patched.status}`);

    const promoted = await api(leader.token, 'PATCH', `/crew/${publicId}`, {
      playerId: joiner.playerId,
      memberAction: 0,
    });
    const officerList = await api(joiner.token, 'GET', '/crew/join-requests');
    record(
      'PATCH promote officer',
      promoted.status === 200 && officerList.status === 200,
      `patch ${promoted.status} list ${officerList.status}`,
    );

    const membersAck = await emit(leaderConn.socket, 'crew:members:get');
    const snapshot = await waitFor(leaderConn.snapshots);
    record(
      'crew:members:get',
      membersAck?.ok === true && snapshot?.crewId === publicId,
      `ack ${JSON.stringify(membersAck)} crew ${snapshot?.crewId}`,
    );

    const officerDelete = await api(joiner.token, 'DELETE', `/crew/${publicId}`, undefined, {
      json: false,
    });
    record('DELETE officer forbidden', officerDelete.status === 403, `status ${officerDelete.status}`);

    const privateCrew = await api(rejector.token, 'POST', '/crew', {
      name: `Priv ${privateTag}`,
      tag: privateTag,
      emblemId: 2,
      visibility: 1,
    });
    privateId = privateCrew.json?.data?.id ?? null;
    const privateCode = privateCrew.json?.data?.crewCode;
    const hidden = await api(
      leader.token,
      'GET',
      `/crew/search?q=${encodeURIComponent(`Priv ${privateTag}`)}`,
    );
    const byCode = await api(
      leader.token,
      'GET',
      `/crew/search?q=${encodeURIComponent(String(privateCode || '').toLowerCase())}`,
    );
    record(
      'private search by code',
      privateCrew.status === 201 &&
        !hidden.json?.data?.rows?.some((row) => row.id === privateId) &&
        byCode.json?.data?.rows?.some((row) => row.id === privateId),
      `create ${privateCrew.status} code ${privateCode}`,
    );
  } finally {
    if (publicId && leaderToken) {
      const deleted = await api(leaderToken, 'DELETE', `/crew/${publicId}`, undefined, {
        json: false,
      });
      record(
        'DELETE leader clears crew',
        deleted.status === 200,
        `status ${deleted.status} ${JSON.stringify(deleted.json)?.slice(0, 120)}`,
      );
      const gone = await api(leaderToken, 'GET', `/crew/${publicId}`);
      record('GET deleted crew', gone.status === 404, `status ${gone.status}`);
    }
    if (privateId && rejectorToken) {
      const deleted = await api(rejectorToken, 'DELETE', `/crew/${privateId}`, undefined, {
        json: false,
      });
      record('DELETE private crew', deleted.status === 200, `status ${deleted.status}`);
    }
    for (const socket of sockets) socket.close();

    const failed = results.filter((item) => !item.pass);
    const outDir = join(dirname(fileURLToPath(import.meta.url)), 'live-test-output');
    mkdirSync(outDir, { recursive: true });
    const outFile = join(outDir, `crew-live-flow-${STAMP}.json`);
    writeFileSync(
      outFile,
      JSON.stringify({ base: BASE, stamp: STAMP, passed: results.length - failed.length, failed: failed.length, results }, null, 2),
    );
    console.log(`report ${outFile}`);
    console.log(`${results.length - failed.length}/${results.length} passed`);
    if (failed.length) process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
