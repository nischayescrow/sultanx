/**
 * Timed HTTP client for remote (production/staging) API testing.
 * No local Nest boot — pure HTTP against BASE_URL.
 */
export type TimingRow = {
  name: string;
  method: string;
  path: string;
  status: number;
  ms: number;
  ok: boolean;
  note?: string;
};

export type LiveClient = {
  baseUrl: string;
  timings: TimingRow[];
  request: (
    name: string,
    method: string,
    path: string,
    options?: {
      token?: string;
      body?: unknown;
      query?: Record<string, string | number | boolean | undefined>;
      /** HTTP statuses treated as pass (default: 2xx) */
      accept?: number[];
      note?: string;
    },
  ) => Promise<{
    status: number;
    body: any;
    ms: number;
    ok: boolean;
    headers: Headers;
  }>;
  printTimingReport: () => void;
  writeTimingReport: (filePath: string) => void;
};

export function createLiveClient(baseUrl: string): LiveClient {
  const base = baseUrl.replace(/\/$/, '');
  const timings: TimingRow[] = [];

  const request: LiveClient['request'] = async (
    name,
    method,
    path,
    options = {},
  ) => {
    const { token, body, query, accept, note } = options;
    let url = `${base}${path.startsWith('/') ? path : `/${path}`}`;
    if (query) {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(query)) {
        if (v === undefined || v === null) continue;
        qs.set(k, String(v));
      }
      const s = qs.toString();
      if (s) url += `?${s}`;
    }

    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    const start = performance.now();
    let status = 0;
    let resBody: any = null;
    let resHeaders = new Headers();
    let networkErr: string | undefined;

    try {
      const res = await fetch(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      status = res.status;
      resHeaders = res.headers;
      const text = await res.text();
      try {
        resBody = text ? JSON.parse(text) : null;
      } catch {
        resBody = text;
      }
    } catch (e: any) {
      networkErr = e?.message ?? String(e);
      status = 0;
    }

    const ms = Math.round(performance.now() - start);
    const accepted = accept ?? [];
    const ok =
      networkErr == null &&
      (accepted.length > 0
        ? accepted.includes(status)
        : status >= 200 && status < 300);

    timings.push({
      name,
      method,
      path: path + (query ? `?${new URLSearchParams(query as any)}` : ''),
      status,
      ms,
      ok,
      note: networkErr ? `network: ${networkErr}` : note,
    });

    return { status, body: resBody, ms, ok, headers: resHeaders };
  };

  const printTimingReport = () => {
    // eslint-disable-next-line no-console
    console.log('\n========== API RESPONSE TIMES (live) ==========');
    // eslint-disable-next-line no-console
    console.log(
      `${'RESULT'.padEnd(6)} ${'MS'.padStart(6)} ${'STATUS'.padStart(6)} ${'METHOD'.padEnd(7)} ${'NAME'}`,
    );
    let sum = 0;
    let n = 0;
    for (const t of timings) {
      sum += t.ms;
      n++;
      const mark = t.ok ? 'PASS' : 'FAIL';
      // eslint-disable-next-line no-console
      console.log(
        `${mark.padEnd(6)} ${String(t.ms).padStart(6)} ${String(t.status).padStart(6)} ${t.method.padEnd(7)} ${t.name}` +
          (t.note ? `  (${t.note})` : ''),
      );
    }
    if (n) {
      const sorted = [...timings].map((t) => t.ms).sort((a, b) => a - b);
      const p95 = sorted[Math.min(sorted.length - 1, Math.floor(n * 0.95))];
      // eslint-disable-next-line no-console
      console.log(
        `--- count=${n} avg=${Math.round(sum / n)}ms p95=${p95}ms max=${sorted[sorted.length - 1]}ms min=${sorted[0]}ms ---`,
      );
    }
    // eslint-disable-next-line no-console
    console.log('================================================\n');
  };

  const writeTimingReport = (filePath: string) => {
    const fs = require('fs') as typeof import('fs');
    const path = require('path') as typeof import('path');
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const sorted = [...timings].map((t) => t.ms).sort((a, b) => a - b);
    const n = timings.length;
    const sum = timings.reduce((a, t) => a + t.ms, 0);
    const report = {
      generatedAt: new Date().toISOString(),
      baseUrl: base,
      count: n,
      passed: timings.filter((t) => t.ok).length,
      failed: timings.filter((t) => !t.ok).length,
      avgMs: n ? Math.round(sum / n) : 0,
      p95Ms: n
        ? sorted[Math.min(sorted.length - 1, Math.floor(n * 0.95))]
        : 0,
      maxMs: n ? sorted[sorted.length - 1] : 0,
      minMs: n ? sorted[0] : 0,
      rows: timings,
    };
    fs.writeFileSync(filePath, JSON.stringify(report, null, 2));
  };

  return { baseUrl: base, timings, request, printTimingReport, writeTimingReport };
}

export function extractId(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const b = body as Record<string, any>;
  const candidates = [b.id, b._id, b.data?.id, b.data?._id, b.data?.data?.id];
  for (const c of candidates) {
    if (typeof c === 'string' && c.length >= 12) return c;
    if (c && typeof c === 'object' && c.toString) {
      const s = String(c);
      if (s && s !== '[object Object]' && s.length >= 12) return s;
    }
  }
  return undefined;
}
