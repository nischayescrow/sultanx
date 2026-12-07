import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { SCORING_CONSTANTS_V1 } from './constants.v1';
import { assembleTimeline, scoreTimeline } from './drift-scorer';
import { batchHash, verifyBatchSignature } from './contract/batch-signature';
import {
  buildGoldenVector,
  GOLDEN_RECIPES,
  GoldenVector,
} from './golden/golden-builder';

/**
 * Shared golden vectors in `contract/golden/`. Regenerate after changing a
 * recipe with: UPDATE_GOLDEN=1 npx jest golden-vectors
 */
const GOLDEN_DIR = join(__dirname, '../../../contract/golden');
const UPDATE = process.env.UPDATE_GOLDEN === '1';

function load(name: string): GoldenVector {
  return JSON.parse(
    readFileSync(join(GOLDEN_DIR, `${name}.json`), 'utf8'),
  ) as GoldenVector;
}

describe('contract golden vectors', () => {
  if (UPDATE) {
    it('writes the golden files', () => {
      if (!existsSync(GOLDEN_DIR)) mkdirSync(GOLDEN_DIR, { recursive: true });
      for (const recipe of GOLDEN_RECIPES) {
        writeFileSync(
          join(GOLDEN_DIR, `${recipe.name}.json`),
          `${JSON.stringify(buildGoldenVector(recipe), null, 1)}\n`,
        );
      }
    });
    return;
  }

  describe.each(GOLDEN_RECIPES.map((r) => [r.name, r] as const))(
    '%s',
    (name, recipe) => {
      const vector = load(name);

      it('matches its recipe (files are up to date)', () => {
        expect(vector).toEqual(buildGoldenVector(recipe));
      });

      it('has valid signatures and an unbroken hash chain', () => {
        let prev: string | null = null;
        vector.batches.forEach((batch, seq) => {
          expect(batch.seq).toBe(seq);
          expect(batch.prev_hash).toBe(prev);
          expect(
            verifyBatchSignature(
              batch as unknown as Record<string, unknown>,
              vector.test_key,
            ),
          ).toBe(true);
          prev = batchHash(batch as unknown as Record<string, unknown>);
        });
      });

      it('scores exactly to `expected`', () => {
        const res = scoreTimeline(
          assembleTimeline(vector.batches),
          SCORING_CONSTANTS_V1,
        );
        expect(res.stats).toEqual(vector.expected.stats);
        expect(res.drifts).toEqual(vector.expected.drifts);
      });
    },
  );

  it('detects a tampered batch', () => {
    const vector = load('gv01_ds7_240pts');
    const batch = structuredClone(vector.batches[0]);
    batch.samples.vx[30] += 500;
    expect(
      verifyBatchSignature(
        batch as unknown as Record<string, unknown>,
        vector.test_key,
      ),
    ).toBe(false);
  });

  it('pins the headline expectations', () => {
    expect(load('gv01_ds7_240pts').expected.stats.drift_points).toBe(240);
    expect(
      load('gv02_speed_band_edges').expected.drifts.map((d) => d.points_q / 20),
    ).toEqual([10, 10, 15, 15, 20, 20, 25]);
    expect(
      load('gv03_angle_band_edges').expected.drifts.map((d) => d.points_q / 20),
    ).toEqual([8, 8, 12, 12, 16, 16, 20, 20, 12, 12, 8, 8]);
    expect(
      load('gv04_drift_breaks').expected.drifts.map((d) => d.break),
    ).toEqual(['grip', 'collision', 'collision', 'inactive', 'speed', 'end']);
    expect(load('gv05_wall_wedge').expected.stats.drift_points).toBe(0);
    expect(load('gv06_multi_batch_chain').batches).toHaveLength(5);
  });
});
