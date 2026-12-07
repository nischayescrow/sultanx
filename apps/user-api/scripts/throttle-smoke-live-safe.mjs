/**
 * LIVE-safe Nest Throttler smoke.
 * - Explicit live host only when API_BASE_URL is set by caller
 * - Skips seed / seedEquipe / reset / claim / and all mutating non-auth routes
 * - No auth tokens — protected routes should 401 after throttle allows
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = (process.env.API_BASE_URL || '').replace(/\/$/, '');
if (!BASE) {
  console.error('Refuse to run: set API_BASE_URL explicitly (live host).');
  process.exit(1);
}
if (/localhost|127\.0\.0\.1/i.test(BASE)) {
  console.error('This script is for live only. Use scripts/throttle-smoke.mjs for local.');
  process.exit(1);
}

const SHORT_LIMIT = Number(process.env.THROTTLE_SHORT_LIMIT || 20);
const AUTH_SHORT_LIMIT = 5;
const CONCURRENCY = 8;
const BETWEEN_ROUTES_MS = 1100;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.join(__dirname, '..', 'src');
const DUMMY_OID = '000000000000000000000000';

/** Paths/methods that can mutate live DB or affect other users — never burst these. */
function isUnsafeLiveRoute(route) {
  const p = route.path.toLowerCase();
  const m = route.method;

  if (/seed|reset|claim|delete|create|update|send|preview|complete|replace|upsert|link|unlink/.test(p)) {
    return true;
  }
  if (p.includes('seedequipe') || p.includes('seedEquipe'.toLowerCase())) {
    return true;
  }
  // Auth login/refresh are OK (invalid body → 400, used for tighter throttle check)
  if (p.startsWith('/auth/login') || p === '/auth/refresh') {
    return false;
  }
  // Anything that writes
  if (m === 'POST' || m === 'PATCH' || m === 'PUT' || m === 'DELETE') {
    return true;
  }
  return false;
}

function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, out);
    else if (ent.name.endsWith('.controller.ts')) out.push(full);
  }
  return out;
}

function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

function parseRoutes(file) {
  const raw = stripComments(fs.readFileSync(file, 'utf8'));
  const ctrl = raw.match(/@Controller\(\s*(?:'([^']*)'|"([^"]*)")?\s*\)/);
  if (!ctrl) return [];
  const base = (ctrl[1] ?? ctrl[2] ?? '').replace(/^\//, '').replace(/\/$/, '');

  const routes = [];
  const re =
    /@(Get|Post|Patch|Put|Delete)\(\s*(?:'([^']*)'|"([^"]*)")?\s*\)/g;
  let m;
  while ((m = re.exec(raw))) {
    const method = m[1].toUpperCase();
    let seg = (m[2] ?? m[3] ?? '').replace(/^\//, '');
    seg = seg.replace(/:([A-Za-z0-9_]+)/g, DUMMY_OID);
    const parts = [base, seg].filter(Boolean);
    const fullPath = `/${parts.join('/')}`.replace(/\/+/g, '/');
    routes.push({ method, path: fullPath });
  }
  return routes;
}

function isAuthTight(route) {
  return (
    route.path.startsWith('/auth/login') || route.path === '/auth/refresh'
  );
}

function isHealth(route) {
  return route.path === '/health';
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForHealth(timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) return true;
    } catch {
      // retry
    }
    await sleep(1000);
  }
  return false;
}

async function oneRequest(route) {
  const headers = { Accept: 'application/json' };
  const init = { method: route.method, headers };
  if (route.method !== 'GET' && route.method !== 'DELETE') {
    headers['Content-Type'] = 'application/json';
    init.body = '{}';
  }
  try {
    const res = await fetch(`${BASE}${route.path}`, init);
    await res.arrayBuffer().catch(() => undefined);
    return res.status;
  } catch (err) {
    return `ERR:${err.cause?.code || err.message}`;
  }
}

async function mapPool(count, concurrency, worker) {
  const results = new Array(count);
  let next = 0;
  async function run() {
    while (next < count) {
      const i = next++;
      results[i] = await worker(i);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, count) }, () => run()),
  );
  return results;
}

async function burst(route) {
  const limit = isAuthTight(route) ? AUTH_SHORT_LIMIT : SHORT_LIMIT;
  const count = isHealth(route) ? SHORT_LIMIT + 5 : limit + 5;
  const statuses = await mapPool(count, CONCURRENCY, () => oneRequest(route));
  const got429 = statuses.filter((s) => s === 429).length;
  const errors = statuses.filter(
    (s) => typeof s === 'string' && String(s).startsWith('ERR:'),
  );
  const sample = [...new Set(statuses.filter((s) => s !== 429))].slice(0, 6);

  let verdict;
  if (errors.length) verdict = 'ERROR';
  else if (isHealth(route)) verdict = got429 === 0 ? 'PASS' : 'FAIL';
  else verdict = got429 > 0 ? 'PASS' : 'FAIL';

  return {
    method: route.method,
    path: route.path,
    requests: count,
    expectedLimit: isHealth(route) ? 'skip' : limit,
    got429,
    otherStatuses: sample,
    verdict,
  };
}

async function main() {
  const files = walk(srcRoot);
  const routes = [];
  const seen = new Set();
  const skipped = [];

  for (const f of files) {
    for (const r of parseRoutes(f)) {
      const key = `${r.method} ${r.path}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (isUnsafeLiveRoute(r)) {
        skipped.push(key);
        continue;
      }
      routes.push(r);
    }
  }

  console.log(`LIVE throttle smoke @ ${BASE}`);
  console.log(`Safe routes: ${routes.length}`);
  console.log(`Skipped (seed/mutate/etc): ${skipped.length}`);
  console.log('Skipped list:');
  for (const s of skipped) console.log(`  - ${s}`);
  console.log('');

  if (!(await waitForHealth())) {
    console.error('Live server health check failed:', BASE);
    process.exit(1);
  }
  console.log('Health OK. Bursting safe routes...\n');

  const results = [];
  for (const route of routes) {
    const row = await burst(route);
    results.push(row);
    const mark = row.verdict === 'PASS' ? 'OK' : row.verdict;
    console.log(
      `[${mark}] ${row.method.padEnd(6)} ${row.path} | 429x${row.got429}/${row.requests} | other=${JSON.stringify(row.otherStatuses)} | limit=${row.expectedLimit}`,
    );
    await sleep(BETWEEN_ROUTES_MS);
  }

  const pass = results.filter((r) => r.verdict === 'PASS');
  const fail = results.filter((r) => r.verdict === 'FAIL');
  const error = results.filter((r) => r.verdict === 'ERROR');

  console.log('\n===== SUMMARY =====');
  console.log(`Total tested: ${results.length}`);
  console.log(`Skipped:      ${skipped.length}`);
  console.log(`PASS:         ${pass.length}`);
  console.log(`FAIL:         ${fail.length}`);
  console.log(`ERROR:        ${error.length}`);
  if (fail.length) {
    console.log('\nFailed:');
    for (const f of fail) {
      console.log(`  ${f.method} ${f.path} (429=${f.got429})`);
    }
  }
  if (error.length) {
    console.log('\nErrors:');
    for (const e of error) {
      console.log(`  ${e.method} ${e.path} ${JSON.stringify(e.otherStatuses)}`);
    }
  }

  process.exit(fail.length || error.length ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
