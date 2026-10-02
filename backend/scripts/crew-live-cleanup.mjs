import { writeFileSync } from 'fs';

const BASE = 'http://64.227.171.181:5000';
const STAMP = 'muqqq3rk';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function login(i) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await fetch(`${BASE}/auth/login/guest`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        auth_id: `crewqa-${STAMP}-${i}`,
        primaryPlatform: 0,
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (res.status === 429) {
      await sleep(4000);
      continue;
    }
    if (!res.ok) throw new Error(`login ${i} ${res.status}`);
    return body.access_token;
  }
  throw new Error(`throttled ${i}`);
}

async function getJson(token, path) {
  const res = await fetch(`${BASE}${path}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

async function del(token, path) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'DELETE',
    headers: { authorization: `Bearer ${token}` },
  });
  const text = await res.text();
  return { status: res.status, body: text.slice(0, 180) };
}

const token0 = await login(0);
await sleep(3200);
const publicSearch = await getJson(token0, '/crew/search?q=CR-19666');
const privateSearch = await getJson(token0, '/crew/search?q=CR-19010');
const publicId = publicSearch.json?.data?.rows?.[0]?.id;
const privateId = privateSearch.json?.data?.rows?.[0]?.id;
console.log('ids', publicId, privateId);

const leaders = { public: null, private: null };
for (let i = 0; i < 33 && (!leaders.public || !leaders.private); i++) {
  const token = i === 0 ? token0 : await login(i);
  if (i !== 0) await sleep(3200);
  if (publicId && !leaders.public) {
    const detail = await getJson(token, `/crew/${publicId}`);
    if (detail.json?.data?.myRole === 0) leaders.public = token;
  }
  if (privateId && !leaders.private) {
    const detail = await getJson(token, `/crew/${privateId}`);
    if (detail.json?.data?.myRole === 0) leaders.private = token;
  }
  console.log('scanned', i, 'leaders', !!leaders.public, !!leaders.private);
}

const deleted = {};
if (leaders.public) deleted.public = await del(leaders.public, `/crew/${publicId}`);
if (leaders.private) deleted.private = await del(leaders.private, `/crew/${privateId}`);
console.log(JSON.stringify(deleted));
writeFileSync(
  'scripts/live-test-output/crew-live-cleanup.json',
  JSON.stringify({ publicId, privateId, deleted }, null, 2),
);
