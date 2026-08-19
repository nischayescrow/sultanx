/**
 * Bench APIs that invalidate per-user Redis lang caches.
 * Usage: node --env-file=.env scripts/delpattern-hotpath-bench.mjs [iterations]
 */
const BASE = (
  process.env.API_BASE_URL || `http://localhost:${process.env.PORT || 5000}`
).replace(/\/$/, '');
const ITERATIONS = Math.max(1, Number(process.argv[2] || 5));

async function guestLogin(tag) {
  const res = await fetch(`${BASE}/auth/login/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      auth_id: `del-bench-${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      primaryPlatform: 0,
    }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.access_token) {
    throw new Error(`login failed: ${res.status} ${JSON.stringify(body)}`);
  }
  return body.access_token;
}

async function timed(path, { method = 'GET', token, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const start = performance.now();
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  return {
    ms: Math.round(performance.now() - start),
    status: res.status,
    ok: res.ok,
    body: json,
  };
}

function avg(arr) {
  if (!arr.length) return null;
  return Math.round(arr.reduce((a, b) => a + b, 0) / arr.length);
}

async function main() {
  console.log(`delPattern hot-path bench @ ${BASE} (${ITERATIONS} runs)\n`);
  const health = await timed('/health');
  if (!health.ok) throw new Error(`server not reachable health=${health.status}`);

  const claimMs = [];
  const invGetMs = [];
  const invPatchMs = [];
  const carPatchMs = [];
  const userPatchMs = [];
  const userDeleteMs = [];

  for (let i = 0; i < ITERATIONS; i++) {
    const token = await guestLogin(i);

    await timed('/reward/daily-reward', { token });
    const claim = await timed('/reward/claim?isBumper=false', { token });
    if (claim.ok) claimMs.push(claim.ms);

    const invGet = await timed('/inventory/user', { token });
    if (invGet.ok) invGetMs.push(invGet.ms);
    const data = invGet.body?.data ?? invGet.body ?? {};
    const avatar = data.equipped_avatar ?? data.equippedAvatar;
    const patch = await timed('/inventory/user/update', {
      method: 'PATCH',
      token,
      body:
        typeof avatar === 'number'
          ? { equipped_avatar: avatar }
          : { equipped_character: data.equipped_character ?? 1 },
    });
    if (patch.ok) invPatchMs.push(patch.ms);

    const configs = data.car_configs ?? data.carConfigs ?? [];
    const firstCfg = Array.isArray(configs) ? configs[0] : null;
    const skin =
      firstCfg?.eqpCarSkins ??
      firstCfg?.eqp_car_skins ??
      data.equipped_globalSkin;
    if (typeof skin === 'number') {
      const carPatch = await timed('/inventory/user/update', {
        method: 'PATCH',
        token,
        body: {
          car_configs: [{ eqpCarSkins: skin }],
        },
      });
      if (carPatch.ok) carPatchMs.push(carPatch.ms);
      else console.log(`  car patch fail #${i + 1}: ${carPatch.status} ${JSON.stringify(carPatch.body)?.slice(0, 180)}`);
    }

    const userPatch = await timed('/user/update', {
      method: 'PATCH',
      token,
      body: { firstName: `Bench${i}` },
    });
    if (userPatch.ok) userPatchMs.push(userPatch.ms);

    const del = await timed('/user/delete/me', { method: 'DELETE', token });
    if (del.ok) userDeleteMs.push(del.ms);

    console.log(
      `#${i + 1} claim=${claim.ms}ms/${claim.status} invGet=${invGet.ms}ms invPatch=${patch.ms}ms/${patch.status} userPatch=${userPatch.ms}ms userDel=${del.ms}ms`,
    );
  }

  const report = {
    iterations: ITERATIONS,
    GET_reward_claim: { n: claimMs.length, avgMs: avg(claimMs), samples: claimMs },
    GET_inventory_user: { n: invGetMs.length, avgMs: avg(invGetMs), samples: invGetMs },
    PATCH_inventory_user_update: { n: invPatchMs.length, avgMs: avg(invPatchMs), samples: invPatchMs },
    PATCH_inventory_car_config: { n: carPatchMs.length, avgMs: avg(carPatchMs), samples: carPatchMs },
    PATCH_user_update: { n: userPatchMs.length, avgMs: avg(userPatchMs), samples: userPatchMs },
    DELETE_user_delete_me: { n: userDeleteMs.length, avgMs: avg(userDeleteMs), samples: userDeleteMs },
  };

  console.log('\n--- AVERAGES ---');
  for (const [k, v] of Object.entries(report)) {
    if (k === 'iterations') continue;
    console.log(`${k}: n=${v.n} avg=${v.avgMs ?? 'n/a'}ms`);
  }
  console.log('\nJSON_RESULT_START');
  console.log(JSON.stringify(report, null, 2));
  console.log('JSON_RESULT_END');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
