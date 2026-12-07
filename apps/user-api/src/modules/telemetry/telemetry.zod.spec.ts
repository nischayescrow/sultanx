import { readFileSync } from 'fs';
import { join } from 'path';
import * as z from 'zod';
import { telemetryBatchSchema, telemetryBatchShape } from './telemetry.zod';

type Json = Record<string, any>;

const contract: { $defs: Record<string, Json> } = JSON.parse(
  readFileSync(
    join(__dirname, '../../../contract/sultanx-match.v1.schema.json'),
    'utf8',
  ),
);

const SAFE = Number.MAX_SAFE_INTEGER;

/**
 * Reduces a JSON schema node to what both sides must agree on: object keys,
 * required keys and closedness, array limits, integer bounds, string
 * patterns, enums and consts. `$ref`s are resolved against the contract.
 */
function norm(node: Json, defs: Record<string, Json> = {}): unknown {
  while (node.$ref) node = defs[String(node.$ref).split('/').pop()!];
  const branches: Json[] | undefined = node.oneOf ?? node.anyOf;
  if (branches) {
    const rest = branches.filter((b) => b.type !== 'null');
    if (rest.length === 1 && branches.length === 2) {
      return { nullable: norm(rest[0], defs) };
    }
    return { anyOf: branches.map((b) => norm(b, defs)) };
  }
  if (Array.isArray(node.type) && node.type.includes('null')) {
    const type = node.type.find((t: string) => t !== 'null');
    return { nullable: norm({ ...node, type }, defs) };
  }
  if (node.const !== undefined) return { const: node.const };
  if (node.enum) return { enum: [...node.enum].sort() };
  switch (node.type) {
    case 'object':
      return {
        object: Object.fromEntries(
          Object.entries(node.properties ?? {})
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([k, v]) => [k, norm(v as Json, defs)]),
        ),
        required: [...(node.required ?? [])].sort(),
        closed: node.additionalProperties === false,
      };
    case 'array':
      return { array: norm(node.items, defs), maxItems: node.maxItems };
    case 'integer':
      return {
        integer: [
          node.minimum === -SAFE ? undefined : node.minimum,
          node.maximum === SAFE ? undefined : node.maximum,
        ],
      };
    case 'string':
      return { string: node.pattern ?? null };
    default:
      return { type: node.type };
  }
}

const EXAMPLE = {
  v: 1,
  match_id: '6710f0c2a1b2c3d4e5f60718',
  ticket_id: '01JAB3Q7Z9K2M4N6P8R0S2T4V6',
  slot: 1,
  seq: 12,
  tick_start: 1200,
  tick_count: 3,
  prev_hash: '9f2c4e1b7a6d5c3e2f1a0b9c8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f3a2b1c0d9e',
  samples: {
    px: [120340, 120548, 120755],
    py: [210, 210, 211],
    pz: [-45020, -44810, -44601],
    vx: [4160, 4155, 4150],
    vy: [0, 0, 0],
    vz: [4170, 4175, 4180],
    yaw: [12000, 12030, 12060],
    spd: [1500, 1500, 1501],
    slip: [750, 752, 755],
    fl: [0, 0, 0],
    thr: [100, 100, 100],
    brk: [0, 0, 0],
    str: [-62, -60, -58],
    hb: [0, 0, 0],
  },
  events: [],
  observed: [{ tick: 1200, slot: 0, px: 118870, pz: -46990, yaw: 9050 }],
  hud: { points_total: 5212 },
  sig: 'r1Xo0m9tC0vJmD8yC4m7l1k7Wq0bT2aP5uYcZcE3e2Q=',
};

describe('telemetry zod mirror vs contract TelemetryBatch', () => {
  it('has the same fields, required keys, limits and patterns', () => {
    const fromZod = norm(z.toJSONSchema(telemetryBatchShape) as Json);
    const fromContract = norm(contract.$defs.TelemetryBatch, contract.$defs);
    expect(fromZod).toEqual(fromContract);
  });

  it('accepts the contract example batch', () => {
    expect(telemetryBatchSchema.safeParse(EXAMPLE).success).toBe(true);
  });

  it('rejects what the contract states in prose', () => {
    const bad = (patch: (b: any) => void) => {
      const b = structuredClone(EXAMPLE) as any;
      patch(b);
      return telemetryBatchSchema.safeParse(b).success;
    };
    // every array length must equal tick_count
    expect(bad((b) => b.samples.px.pop())).toBe(false);
    expect(bad((b) => (b.tick_count = 4))).toBe(false);
    // events / observations inside the batch, never the own slot
    expect(bad((b) => b.events.push({ tick: 1203, type: 'collision' }))).toBe(
      false,
    );
    expect(bad((b) => (b.observed[0].slot = 1))).toBe(false);
    // closed objects, bounds
    expect(bad((b) => (b.xp = 10))).toBe(false);
    expect(bad((b) => (b.samples.slip[0] = 1801))).toBe(false);
    expect(bad((b) => (b.slot = 8))).toBe(false);
    expect(bad((b) => (b.v = 2))).toBe(false);
    expect(bad((b) => (b.prev_hash = 'abc'))).toBe(false);
    expect(bad((b) => (b.samples.px[0] = 1.5))).toBe(false);
  });
});
