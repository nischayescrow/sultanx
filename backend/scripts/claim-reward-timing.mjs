/**
 * Measure GET /reward/claim on local vs production.
 * Uses a new guest per successful-claim sample (once per day per user).
 */
const SAMPLES = 5;
const TARGETS = [
  { name: 'local', base: 'http://localhost:5000' },
  { name: 'production', base: 'http://64.227.171.181:5000' },
];

function summary(values) {
  if (!values.length) return { n: 0, min: 0, max: 0, avg: 0, p50: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  const mid = Math.floor((sorted.length - 1) / 2);
  return {
    n: sorted.length,
    min: sorted[0],
    max: sorted[sorted.length - 1],
    avg: Math.round(sum / sorted.length),
    p50: sorted[mid],
  };
}

async function timedFetch(base, method, path, { token, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const start = performance.now();
  let status = 0;
  let resBody = null;
  let err = '';
  try {
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    status = res.status;
    const text = await res.text();
    try {
      resBody = text ? JSON.parse(text) : null;
    } catch {
      resBody = text;
    }
  } catch (e) {
    err = e?.message ?? String(e);
  }
  return {
    ms: Math.round(performance.now() - start),
    status,
    body: resBody,
    err,
  };
}

function claimOutcome(row) {
  if (row.err) return `network: ${row.err}`;
  const msg =
    row.body?.message ||
    row.body?.error ||
    row.body?.data?.message ||
    '';
  return `${row.status} ${msg}`.trim();
}

async function guestLogin(base) {
  const auth_id = `claim-bench-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const row = await timedFetch(base, 'POST', '/auth/login/guest', {
    body: { auth_id },
  });
  const token = row.body?.access_token;
  return { ...row, auth_id, token };
}

async function measureTarget(target) {
  const healthRows = [];
  for (let i = 0; i < 3; i++) {
    healthRows.push(await timedFetch(target.base, 'GET', '/health'));
  }

  const claims = [];
  let alreadyClaimed = null;

  for (let i = 0; i < SAMPLES; i++) {
    const login = await guestLogin(target.base);
    if (!login.token) {
      claims.push({
        sample: i + 1,
        claimMs: login.ms,
        loginMs: login.ms,
        status: login.status,
        outcome: `login failed: ${claimOutcome(login)}`,
        ok: false,
      });
      continue;
    }

    const claim = await timedFetch(
      target.base,
      'GET',
      '/reward/claim?isBumper=false',
      { token: login.token },
    );
    const ok = claim.status === 200;
    claims.push({
      sample: i + 1,
      claimMs: claim.ms,
      loginMs: login.ms,
      status: claim.status,
      outcome: claimOutcome(claim),
      ok,
    });

    if (i === SAMPLES - 1 && login.token) {
      const retry = await timedFetch(
        target.base,
        'GET',
        '/reward/claim?isBumper=false',
        { token: login.token },
      );
      alreadyClaimed = {
        claimMs: retry.ms,
        status: retry.status,
        outcome: claimOutcome(retry),
      };
    }
  }

  const successMs = claims.filter((c) => c.ok).map((c) => c.claimMs);
  const healthMs = healthRows.filter((h) => h.status === 200).map((h) => h.ms);

  return {
    name: target.name,
    base: target.base,
    health: healthRows.map((h) => ({
      ms: h.ms,
      status: h.status,
      err: h.err,
    })),
    healthSummary: summary(healthMs),
    claims,
    successSummary: summary(successMs),
    alreadyClaimed,
  };
}

async function main() {
  const results = [];
  for (const target of TARGETS) {
    console.log(`Measuring ${target.name} @ ${target.base} ...`);
    results.push(await measureTarget(target));
  }

  const out = {
    generatedAt: new Date().toISOString(),
    endpoint: 'GET /reward/claim?isBumper=false',
    samplesPerEnv: SAMPLES,
    results,
  };

  console.log('\nJSON_RESULT_START');
  console.log(JSON.stringify(out, null, 2));
  console.log('JSON_RESULT_END');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
