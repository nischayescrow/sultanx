/**
 * Live multi-user crew check. Creates disposable guests, fills one public
 * crew to maxMembers, then exercises the four-screen APIs and sockets.
 */
import { io } from 'socket.io-client';
import { writeFileSync, mkdirSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const BASE = (
  process.env.API_BASE_URL || 'http://64.227.171.181:5000'
).replace(/\/$/, '');
const STAMP = Date.now().toString(36);
const USER_COUNT = 33;
const results = [];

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
    return {
      token: body.access_token,
      playerId: String(body.data.id),
    };
  }
  throw new Error(`login throttled ${authId}`);
}

async function api(token, method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text.slice(0, 200) };
  }
  return { status: res.status, json };
}

function connect(token) {
  const socket = io(`${BASE}/socket`, {
    auth: { token },
    transports: ['websocket'],
    reconnection: false,
    timeout: 15000,
  });
  const messages = [];
  const joinRequested = [];
  const inviteReceived = [];
  const snapshots = [];
  socket.on('message', (payload) => messages.push(payload));
  socket.on('crew:join:requested', (payload) => joinRequested.push(payload));
  socket.on('crew:invite:received', (payload) => inviteReceived.push(payload));
  socket.on('crew:members:snapshot', (payload) => snapshots.push(payload));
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
  return { socket, messages, joinRequested, inviteReceived, snapshots, ready };
}

function emit(socket, event, payload) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ timeout: true }), 12000);
    socket.timeout(10000).emit(event, payload ?? {}, (err, ack) => {
      clearTimeout(timer);
      if (err) resolve({ timeout: true });
      else resolve(ack ?? { ok: true });
    });
  });
}

function lastMessage(user) {
  return user.messages.at(-1)?.message ?? '';
}

async function main() {
  const health = await fetch(`${BASE}/auth/login/guest`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  }).catch((error) => error);
  if (health instanceof Error || health.status >= 500) {
    throw new Error(
      `live server not reachable: ${health.status || health.message}`,
    );
  }

  const users = [];
  for (let i = 0; i < USER_COUNT; i++) {
    const authId = `crewqa-${STAMP}-${i}`;
    const session = await login(authId);
    const conn = connect(session.token);
    await conn.ready;
    users.push({ i, ...session, ...conn });
    await sleep(3200);
  }
  record('login and socket', true, `${users.length} guests connected`);

  const leader = users[0];
  const fillers = users.slice(1, 29);
  const invitee = users[29];
  const outsider = users[30];
  const privateLeader = users[31];
  const privateJoiner = users[32];

  const emblems = await api(leader.token, 'GET', '/crew/emblems');
  record(
    'GET /crew/emblems',
    emblems.status === 200 && Array.isArray(emblems.json?.data?.emblemIds),
    `status ${emblems.status} ids ${JSON.stringify(emblems.json?.data?.emblemIds)}`,
  );

  const crewName = `QA${STAMP}`.slice(0, 20);
  const crewTag = `Q${STAMP.replace(/[^a-z0-9]/gi, '').slice(-3)}`
    .toUpperCase()
    .padEnd(4, 'X')
    .slice(0, 4);
  const created = await api(leader.token, 'POST', '/crew', {
    name: crewName,
    tag: crewTag,
    emblemId: 1,
    visibility: 0,
  });
  const crewId = created.json?.data?.id;
  const crewCode = created.json?.data?.crewCode;
  record(
    'POST /crew',
    created.status === 201 && !!crewId && created.json?.data?.memberCount === 1,
    `status ${created.status} code ${crewCode} members ${created.json?.data?.memberCount}`,
  );
  if (!crewId) throw new Error(`create failed ${JSON.stringify(created.json).slice(0, 300)}`);

  const dup = await api(outsider.token, 'POST', '/crew', {
    name: crewName,
    tag: 'ZZ99',
    emblemId: 2,
    visibility: 0,
  });
  record(
    'duplicate crew name',
    dup.status === 400,
    `status ${dup.status} ${dup.json?.message ?? ''}`,
  );

  const friendSend = await emit(invitee.socket, 'friend:request:send', {
    receiver_id: leader.playerId,
  });
  await sleep(800);
  const incoming = await api(
    leader.token,
    'GET',
    '/friend-req/friend/requests?type=received',
  );
  const friendReq = (incoming.json?.data ?? []).find(
    (row) => String(row.sender?.id) === invitee.playerId,
  );
  const friendAccept = friendReq
    ? await emit(leader.socket, 'friend:request:accept', {
        requestId: String(friendReq.id),
      })
    : { missing: true };
  await sleep(500);
  const invite = await emit(leader.socket, 'crew:invite:send', {
    playerId: invitee.playerId,
  });
  await sleep(600);
  const invitationId =
    invitee.inviteReceived.at(-1)?.invitationId ??
    (
      await api(invitee.token, 'GET', '/crew/invites/received')
    ).json?.data?.[0]?.id;
  const inviteAccept = invitationId
    ? await emit(invitee.socket, 'crew:invite:respond', {
        requestId: String(invitationId),
        accept: true,
      })
    : { missing: true };
  const afterInvite = await api(leader.token, 'GET', `/crew/${crewId}`);
  record(
    'invite friend then accept',
    invite?.ok === true &&
      inviteAccept?.ok === true &&
      afterInvite.json?.data?.memberCount === 2,
    `friendSend ${JSON.stringify(friendSend)} invite ${JSON.stringify(invite)} accept ${JSON.stringify(inviteAccept)} count ${afterInvite.json?.data?.memberCount} msg ${invitee.messages.at(-1)?.message ?? ''}`,
  );

  await Promise.all(
    fillers.map((user) =>
      emit(user.socket, 'crew:join:request', { crewId }),
    ),
  );
  await sleep(1000);
  let pending = await api(leader.token, 'GET', '/crew/join-requests');
  let requests = pending.json?.data?.requests ?? [];
  record(
    'GET /crew/join-requests',
    pending.status === 200 && requests.length >= fillers.length - 2,
    `status ${pending.status} pending ${requests.length}`,
  );

  const byPlayer = new Map(
    users.map((user) => [user.playerId, user]),
  );
  const ordered = requests
    .map((row) => ({
      requestId: String(row.id),
      playerId: String(row.player?.id ?? ''),
    }))
    .filter((row) => byPlayer.has(row.playerId));

  async function acceptSome(staff, rows) {
    const accepted = [];
    for (const row of rows) {
      const ack = await emit(staff.socket, 'crew:join:respond', {
        requestId: row.requestId,
        accept: true,
      });
      const msg = lastMessage(staff);
      if (ack?.ok === true && ack.status === 200) accepted.push(row);
      else if (String(msg).toLowerCase().includes('too many') || ack?.ok === false && staff.messages.at(-1)?.status === 429) {
        break;
      } else {
        record(
          'accept join',
          false,
          `staff ${staff.i} ack ${JSON.stringify(ack)} msg ${msg}`,
        );
        break;
      }
    }
    return accepted;
  }

  const firstWave = await acceptSome(leader, ordered.slice(0, 18));
  const promoted = firstWave[0];
  const promoteAck = await api(leader.token, 'PATCH', `/crew/${crewId}`, {
    playerId: promoted.playerId,
    memberAction: 0,
  });
  const officer = byPlayer.get(promoted.playerId);
  const rest = ordered.filter(
    (row) => !firstWave.some((done) => done.requestId === row.requestId),
  );
  const secondWave = await acceptSome(officer, rest);
  if (firstWave.length + secondWave.length < ordered.length) {
    await sleep(61000);
    const still = await api(leader.token, 'GET', '/crew/join-requests');
    const leftover = (still.json?.data?.requests ?? []).map((row) => ({
      requestId: String(row.id),
      playerId: String(row.player?.id ?? ''),
    }));
    await acceptSome(leader, leftover);
  }

  const full = await api(leader.token, 'GET', `/crew/${crewId}`);
  const memberCount = full.json?.data?.memberCount;
  const maxMembers = full.json?.data?.maxMembers;
  record(
    'fill crew to max',
    memberCount === maxMembers && maxMembers === 30,
    `memberCount ${memberCount} max ${maxMembers} promote ${promoteAck.status} ${promoteAck.json?.message ?? ''}`,
  );

  const detailMembers = full.json?.data?.members ?? [];
  record(
    'GET /crew/:id includes members',
    detailMembers.length === memberCount &&
      detailMembers.some((member) => member.isMe === true),
    `members ${detailMembers.length} myRole ${full.json?.data?.myRole}`,
  );

  const searchName = await api(
    outsider.token,
    'GET',
    `/crew/search?q=${encodeURIComponent(crewName)}`,
  );
  const foundPublic = (searchName.json?.data?.rows ?? []).find(
    (row) => row.id === crewId,
  );
  record(
    'public name search',
    !!foundPublic && foundPublic.joinState === 2,
    `rows ${searchName.json?.data?.rows?.length ?? 0} joinState ${foundPublic?.joinState} visibility ${foundPublic?.visibility}`,
  );

  const fullJoin = await emit(outsider.socket, 'crew:join:request', { crewId });
  record(
    'join request when crew is full',
    fullJoin?.ok === false,
    `ack ${JSON.stringify(fullJoin)} msg ${lastMessage(outsider)}`,
  );

  const member = fillers.find((user) => user.playerId !== promoted.playerId);
  const memberCard = await api(member.token, 'PATCH', `/crew/${crewId}`, {
    name: 'Nope',
  });
  record(
    'member cannot edit crew card',
    memberCard.status === 400,
    `status ${memberCard.status} ${memberCard.json?.message ?? ''}`,
  );

  const mixed = await api(leader.token, 'PATCH', `/crew/${crewId}`, {
    name: 'Nope',
    playerId: member.playerId,
    memberAction: 2,
  });
  record(
    'PATCH rejects card plus member action',
    mixed.status === 400,
    `status ${mixed.status} ${mixed.json?.message ?? ''}`,
  );

  const roles = detailMembers.filter((row) => row.role === 2).slice(0, 4);
  const officerTargets = roles.map((row) => row.id);
  const promoteResults = [];
  for (const playerId of officerTargets) {
    const ack = await api(leader.token, 'PATCH', `/crew/${crewId}`, {
      playerId,
      memberAction: 0,
    });
    promoteResults.push({ playerId, status: ack.status, message: ack.json?.message });
  }
  const officerCount = (
    await api(leader.token, 'GET', `/crew/${crewId}`)
  ).json?.data?.officerCount;
  record(
    'officer cap is 3',
    officerCount === 3 && promoteResults.filter((row) => row.status === 200).length <= 2,
    `officerCount ${officerCount} results ${JSON.stringify(promoteResults)}`,
  );

  const officerUser = users.find((user) => user.playerId === officerTargets[0]) || officer;
  const memberTarget = (
    await api(leader.token, 'GET', `/crew/${crewId}`)
  ).json?.data?.members?.find((row) => row.role === 2);
  const officerPromote = await api(officerUser.token, 'PATCH', `/crew/${crewId}`, {
    playerId: memberTarget.id,
    memberAction: 0,
  });
  record(
    'officer cannot promote',
    officerPromote.status === 400,
    `status ${officerPromote.status} ${officerPromote.json?.message ?? ''}`,
  );

  const officerRemove = await api(officerUser.token, 'PATCH', `/crew/${crewId}`, {
    playerId: memberTarget.id,
    memberAction: 2,
  });
  const afterOfficerRemove = await api(leader.token, 'GET', `/crew/${crewId}`);
  record(
    'officer can remove a member',
    officerRemove.status === 200 &&
      afterOfficerRemove.json?.data?.memberCount === 29,
    `status ${officerRemove.status} count ${afterOfficerRemove.json?.data?.memberCount} ${officerRemove.json?.message ?? ''}`,
  );

  const rejoin = await emit(users.find((user) => user.playerId === memberTarget.id).socket, 'crew:join:request', {
    crewId,
  });
  await sleep(500);
  const rejoinList = await api(leader.token, 'GET', '/crew/join-requests');
  const rejoinRow = (rejoinList.json?.data?.requests ?? []).find(
    (row) => String(row.player?.id) === memberTarget.id,
  );
  const rejoinAccept = rejoinRow
    ? await emit(leader.socket, 'crew:join:respond', {
        requestId: String(rejoinRow.id),
        accept: true,
      })
    : { missing: true };
  record(
    'freed slot can be filled again',
    rejoin?.ok === true && rejoinAccept?.ok === true,
    `request ${JSON.stringify(rejoin)} accept ${JSON.stringify(rejoinAccept)}`,
  );

  const officersNow = (
    await api(leader.token, 'GET', `/crew/${crewId}`)
  ).json?.data?.members?.filter((row) => row.role === 1) ?? [];
  const officerRemoveOfficer = await api(
    officerUser.token,
    'PATCH',
    `/crew/${crewId}`,
    {
      playerId: officersNow.find((row) => row.id !== officerUser.playerId)?.id,
      memberAction: 2,
    },
  );
  record(
    'officer cannot remove an officer',
    officerRemoveOfficer.status === 400,
    `status ${officerRemoveOfficer.status} ${officerRemoveOfficer.json?.message ?? ''}`,
  );

  const selfRemove = await api(leader.token, 'PATCH', `/crew/${crewId}`, {
    playerId: leader.playerId,
    memberAction: 2,
  });
  record(
    'leader cannot remove self',
    selfRemove.status === 400,
    `status ${selfRemove.status} ${selfRemove.json?.message ?? ''}`,
  );

  const makeLeader = await api(leader.token, 'PATCH', `/crew/${crewId}`, {
    playerId: officerUser.playerId,
    memberAction: 1,
  });
  const afterTransfer = await api(officerUser.token, 'GET', `/crew/${crewId}`);
  record(
    'make leader',
    makeLeader.status === 200 && afterTransfer.json?.data?.myRole === 0,
    `status ${makeLeader.status} newLeaderRole ${afterTransfer.json?.data?.myRole} ${makeLeader.json?.message ?? ''}`,
  );

  const board = await emit(officerUser.socket, 'crew:members:get');
  await sleep(400);
  const snap = officerUser.snapshots.at(-1);
  record(
    'crew:members:get snapshot',
    board?.ok === true && snap && snap.onlineCount >= 1 && snap.memberCount >= 29,
    `ack ${JSON.stringify(board)} online ${snap?.onlineCount} members ${snap?.memberCount} listed ${snap?.members?.length}`,
  );

  const noCrewBoard = await emit(privateLeader.socket, 'crew:members:get');
  record(
    'crew:members:get when not in a crew',
    noCrewBoard?.ok === false && noCrewBoard?.status === 404,
    `ack ${JSON.stringify(noCrewBoard)} msg ${lastMessage(privateLeader)}`,
  );

  const privateName = `PV${STAMP}`.slice(0, 20);
  const privateTag = `P${STAMP.replace(/[^a-z0-9]/gi, '').slice(-3)}`
    .toUpperCase()
    .padEnd(4, 'Z')
    .slice(0, 4);
  const privateCrew = await api(privateLeader.token, 'POST', '/crew', {
    name: privateName,
    tag: privateTag,
    emblemId: 3,
    visibility: 1,
  });
  const privateId = privateCrew.json?.data?.id;
  const privateCode = privateCrew.json?.data?.crewCode;
  const hidden = await api(
    outsider.token,
    'GET',
    `/crew/search?q=${encodeURIComponent(privateName)}`,
  );
  const hiddenRow = (hidden.json?.data?.rows ?? []).find((row) => row.id === privateId);
  const byCode = await api(
    outsider.token,
    'GET',
    `/crew/search?q=${encodeURIComponent(String(privateCode).toLowerCase())}`,
  );
  const codeRow = (byCode.json?.data?.rows ?? []).find((row) => row.id === privateId);
  record(
    'private crew hidden by name, found by code',
    privateCrew.status === 201 && !hiddenRow && codeRow?.visibility === 1,
    `create ${privateCrew.status} code ${privateCode} nameHit ${!!hiddenRow} codeHit ${!!codeRow} visibility ${codeRow?.visibility}`,
  );

  const privateJoin = await emit(outsider.socket, 'crew:join:request', {
    crewId: privateId,
  });
  await sleep(500);
  const privatePending = await api(privateLeader.token, 'GET', '/crew/join-requests');
  const privateRow = (privatePending.json?.data?.requests ?? [])[0];
  const privateAccept = privateRow
    ? await emit(privateLeader.socket, 'crew:join:respond', {
        requestId: String(privateRow.id),
        accept: true,
      })
    : { missing: true };
  const privateDetail = await api(privateLeader.token, 'GET', `/crew/${privateId}`);
  record(
    'private crew join by code search',
    privateJoin?.ok === true &&
      privateAccept?.ok === true &&
      privateDetail.json?.data?.memberCount === 2,
    `join ${JSON.stringify(privateJoin)} accept ${JSON.stringify(privateAccept)} count ${privateDetail.json?.data?.memberCount} msg ${lastMessage(outsider)}`,
  );

  const already = await emit(outsider.socket, 'crew:join:request', { crewId });
  record(
    'player already in a crew cannot request another',
    already?.ok === false,
    `ack ${JSON.stringify(already)} msg ${lastMessage(outsider)}`,
  );

  const targets = await api(
    officerUser.token,
    'GET',
    '/crew/invite-targets?tab=friends',
  );
  record(
    'GET /crew/invite-targets',
    targets.status === 200 && Array.isArray(targets.json?.data),
    `status ${targets.status} rows ${targets.json?.data?.length ?? 0}`,
  );

  const memberList = await api(member.token, 'GET', '/crew/join-requests');
  record(
    'non-staff join-requests is empty',
    memberList.status === 200 &&
      (memberList.json?.data?.requests ?? []).length === 0,
    `status ${memberList.status} requests ${(memberList.json?.data?.requests ?? []).length}`,
  );

  const deletedPrivate = await api(
    privateLeader.token,
    'DELETE',
    `/crew/${privateId}`,
  );
  const deletedPublic = await api(
    officerUser.token,
    'DELETE',
    `/crew/${crewId}`,
  );
  record(
    'leader deletes both test crews',
    deletedPrivate.status === 200 && deletedPublic.status === 200,
    `private ${deletedPrivate.status} public ${deletedPublic.status}`,
  );

  const failed = results.filter((row) => !row.pass);
  console.log(`CREW_LIVE_DONE pass ${results.length - failed.length} fail ${failed.length}`);
  const outDir = join(dirname(fileURLToPath(import.meta.url)), 'live-test-output');
  mkdirSync(outDir, { recursive: true });
  const outPath = join(outDir, `crew-live-${STAMP}.json`);
  writeFileSync(
    outPath,
    JSON.stringify({ base: BASE, stamp: STAMP, crewCode, privateCode, results }, null, 2),
  );
  console.log(outPath);
}

main()
  .catch((error) => {
    console.error('CREW_LIVE_FAIL', error);
    process.exitCode = 1;
  })
  .finally(() => {
    process.exit();
  });
