import { createHash, createHmac, timingSafeEqual } from 'crypto';

/**
 * RFC 8785 (JCS) canonical JSON for contract payloads: object keys sorted by
 * UTF-16 code units, no whitespace, ES number/string serialisation.
 */
export function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  switch (typeof value) {
    case 'number':
      if (!Number.isFinite(value)) {
        throw new Error('canonicalJson: non-finite number');
      }
      return JSON.stringify(value);
    case 'string':
    case 'boolean':
      return JSON.stringify(value);
    case 'object': {
      const obj = value as Record<string, unknown>;
      const keys = Object.keys(obj)
        .filter((key) => obj[key] !== undefined)
        .sort();
      return `{${keys
        .map((key) => `${JSON.stringify(key)}:${canonicalJson(obj[key])}`)
        .join(',')}}`;
    }
    default:
      throw new Error(`canonicalJson: unsupported type ${typeof value}`);
  }
}

/** Batch body without its signature, as signed by the client. */
function unsignedBody(batch: Record<string, unknown>): Record<string, unknown> {
  const rest = { ...batch };
  delete rest.sig;
  return rest;
}

/** base64 HMAC-SHA256(telemetry_key, JCS(batch without `sig`)). */
export function signBatch(
  batch: Record<string, unknown>,
  telemetryKeyB64: string,
): string {
  return createHmac('sha256', Buffer.from(telemetryKeyB64, 'base64'))
    .update(canonicalJson(unsignedBody(batch)))
    .digest('base64');
}

export function verifyBatchSignature(
  batch: Record<string, unknown> & { sig?: unknown },
  telemetryKeyB64: string,
): boolean {
  if (typeof batch.sig !== 'string') return false;
  const expected = Buffer.from(signBatch(batch, telemetryKeyB64), 'base64');
  const given = Buffer.from(batch.sig, 'base64');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** `prev_hash` for the next batch: hex SHA-256 of JCS(batch including `sig`). */
export function batchHash(batch: Record<string, unknown>): string {
  return createHash('sha256').update(canonicalJson(batch)).digest('hex');
}
