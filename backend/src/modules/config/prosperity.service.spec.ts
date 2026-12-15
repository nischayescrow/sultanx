import { BadRequestException } from '@nestjs/common';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from './config.service';
import {
  PROSPERITY_DEFAULTS,
  PROSPERITY_SOURCES,
  upgradeStoredProsperity,
} from './keys/prosperity.schema';
import {
  applyRate,
  indexAt,
  ProsperityService,
  rollbackTarget,
} from './prosperity.service';
import {
  fakeRedis,
  InMemoryConfigEntries,
  InMemoryConfigSnapshots,
} from './testing/in-memory-config.repos';

const STATEMENT = { en: 'Treasury rate up 5%', ar: 'رفع سعر الخزينة 5%' };
const DISCLOSURE = { en: 'Exploit hotfix', ar: 'إصلاح عاجل' };
/** Default calendar (BF19): S1 = Jan 2027; the Ramadan season starts 2027-02-01 00:00 Riyadh. */
const SEASON_2_START = '2027-01-31T21:00:00.000Z';

async function setup() {
  const audits: Array<{
    target: string;
    after: Record<string, unknown> | null;
  }> = [];
  const clock = new ClockService();
  const now = { value: new Date('2027-01-10T12:00:00Z') };
  jest.spyOn(clock, 'now').mockImplementation(() => now.value);
  const redis = fakeRedis();
  const config = new RemoteConfigService(
    new InMemoryConfigEntries() as never,
    new InMemoryConfigSnapshots() as never,
    redis.service as never,
    redis.client as never,
    {
      record: async (c: (typeof audits)[number]) => void audits.push(c),
    } as never,
    clock,
  );
  await config.onModuleInit();
  const prosperity = new ProsperityService(config, clock);
  prosperity.onModuleInit();

  const propose = async (
    input: Parameters<ProsperityService['proposeIndex']>[0],
  ) => {
    const draft = await prosperity.proposeIndex(input, { reason: 'test' });
    await config.activate('prosperity', draft.version, { reason: 'test' });
    return draft;
  };
  return { clock, now, config, prosperity, propose, audits };
}

const codeOf = (err: unknown) =>
  ((err as BadRequestException).getResponse() as { code: string }).code;

describe('ProsperityService', () => {
  it('starts at 1.00 for every source', async () => {
    const { prosperity } = await setup();
    await expect(prosperity.indexFor('match')).resolves.toEqual({
      index: 1,
      index_bp: 10_000,
      fine_tune_bp: 10_000,
    });
  });

  it('rejects 1.00 → 1.06 (step > 5 %)', async () => {
    const { prosperity } = await setup();
    const err = await prosperity
      .proposeIndex({ index: 1.06, statement: STATEMENT })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect(codeOf(err)).toBe('PROSPERITY_STEP_TOO_LARGE');
  });

  it('applies 1.00 → 1.05 from the next season start', async () => {
    const { prosperity, propose, now, config } = await setup();
    const draft = await propose({ index: 1.05, statement: STATEMENT });
    expect(draft.payload.changes[0].effective_from).toBe(SEASON_2_START);

    await expect(prosperity.indexFor('match')).resolves.toMatchObject({
      index: 1,
    });
    await expect(
      prosperity.indexFor('match', new Date('2027-01-31T20:59:59.999Z')),
    ).resolves.toMatchObject({ index: 1 });
    await expect(
      prosperity.indexFor('match', new Date(SEASON_2_START)),
    ).resolves.toMatchObject({ index: 1.05, index_bp: 10_500 });

    // Once in effect it is history: the next step is measured from 1.05.
    now.value = new Date('2027-02-05T00:00:00Z');
    await expect(
      prosperity.proposeIndex({ index: 1.11, statement: STATEMENT }),
    ).rejects.toBeInstanceOf(BadRequestException);
    const ok = await prosperity.proposeIndex({
      index: 1.1025,
      statement: STATEMENT,
    });
    expect(ok.payload.changes).toHaveLength(2);

    // Editing a change already in effect is refused.
    const tampered = structuredClone(
      (await config.getActive('prosperity')).payload,
    );
    tampered.changes[0].index = 1.04;
    await expect(
      config.createDraft('prosperity', tampered),
    ).rejects.toMatchObject({
      response: { code: 'PROSPERITY_HISTORY_IMMUTABLE' },
    });
  });

  it('rejects a change without a Treasury Statement', async () => {
    const { config } = await setup();
    await expect(
      config.createDraft('prosperity', {
        ...PROSPERITY_DEFAULTS,
        changes: [
          {
            index: 1.05,
            effective_from: SEASON_2_START,
            emergency: false,
            statement: null,
            disclosure: null,
          },
        ],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a change that does not start at the season boundary', async () => {
    const { config } = await setup();
    const err = await config
      .createDraft('prosperity', {
        ...PROSPERITY_DEFAULTS,
        changes: [
          {
            index: 1.05,
            effective_from: '2027-01-11T00:00:00.000Z',
            emergency: false,
            statement: STATEMENT,
            disclosure: null,
          },
        ],
      })
      .catch((e: unknown) => e);
    expect(codeOf(err)).toBe('PROSPERITY_SEASON_BOUNDARY_ONLY');
  });

  it('rejects a fine-tune of 1.11 and accepts 1.10', async () => {
    const { config } = await setup();
    const tune = (match: number) => ({
      ...PROSPERITY_DEFAULTS,
      source_fine_tune: { ...PROSPERITY_DEFAULTS.source_fine_tune, match },
    });
    await expect(
      config.createDraft('prosperity', tune(1.11)),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      config.createDraft('prosperity', tune(0.89)),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      config.createDraft('prosperity', tune(1.1)),
    ).resolves.toBeDefined();
  });

  it('rejects an emergency change without a disclosure; applies one with it at once', async () => {
    const { prosperity, propose } = await setup();
    const err = await prosperity
      .proposeIndex({
        index: 0.95,
        statement: STATEMENT,
        emergency: true,
        category: 'exploit',
      })
      .catch((e: unknown) => e);
    expect(codeOf(err)).toBe('PROSPERITY_DISCLOSURE_REQUIRED');

    await propose({
      index: 0.95,
      statement: STATEMENT,
      emergency: true,
      disclosure: DISCLOSURE,
      category: 'exploit',
    });
    await expect(prosperity.indexFor('mission')).resolves.toMatchObject({
      index: 0.95,
    });
  });

  it('row 11: an emergency change is for an exploit only; a boundary change has no category', async () => {
    const { prosperity } = await setup();
    const noCategory = await prosperity
      .proposeIndex({
        index: 0.95,
        statement: STATEMENT,
        emergency: true,
        disclosure: DISCLOSURE,
      })
      .catch((e: unknown) => e);
    expect(codeOf(noCategory)).toBe('PROSPERITY_EMERGENCY_EXPLOIT_ONLY');
    const boundary = await prosperity
      .proposeIndex({ index: 0.95, statement: STATEMENT, category: 'exploit' })
      .catch((e: unknown) => e);
    expect(codeOf(boundary)).toBe('PROSPERITY_CATEGORY_EMERGENCY_ONLY');
  });

  it('takes the next season start from the season calendar (B8)', async () => {
    const { prosperity } = await setup();
    // S1 is one month: the next start is the Ramadan season (Feb 1).
    await expect(
      prosperity.nextSeasonStart(new Date('2027-01-31T20:59:59.999Z')),
    ).resolves.toEqual(new Date(SEASON_2_START));
    // The Ramadan season is two months: the next start is Mar 1.
    await expect(
      prosperity.nextSeasonStart(new Date(SEASON_2_START)),
    ).resolves.toEqual(new Date('2027-03-31T21:00:00.000Z'));
  });

  it('NEW-1: before and during Season 1 the next window is 1 Feb 2027', async () => {
    const { prosperity, propose, now, config } = await setup();
    // Before launch (season index 0) the next window skips Season 1.
    await expect(
      prosperity.nextSeasonStart(new Date('2026-12-15T09:00:00Z')),
    ).resolves.toEqual(new Date(SEASON_2_START));
    await expect(
      prosperity.nextSeasonStart(new Date('2027-01-01T00:00:00Z')),
    ).resolves.toEqual(new Date(SEASON_2_START));

    // A change proposed before 1 Jan waits for 1 Feb (Season 1 = launch values).
    now.value = new Date('2026-12-20T10:00:00Z');
    await propose({
      index: 1.05,
      statement: STATEMENT,
      market_review_ref: 'Market Review S1',
    });
    const { changes } = await config.get('prosperity');
    expect(changes.at(-1)).toMatchObject({
      effective_from: SEASON_2_START,
      market_review_ref: 'Market Review S1',
    });
    await expect(
      prosperity.indexFor('match', new Date('2027-01-15T00:00:00Z')),
    ).resolves.toMatchObject({ index: 1 });
    await expect(
      prosperity.indexFor('milestone', new Date(SEASON_2_START)),
    ).resolves.toMatchObject({ index: 1.05 });
  });

  it('ADM-06b: market_review_ref is copied to the draft and activation audit rows', async () => {
    const { propose, audits } = await setup();
    await propose({
      index: 1.05,
      statement: STATEMENT,
      market_review_ref: 'MR S1 #3',
    });
    const rows = audits.filter(
      (a) =>
        a.target.startsWith('config:prosperity') &&
        (a.after?.version ?? 1) !== 1,
    );
    expect(rows.map((a) => a.after?.market_review_ref)).toEqual([
      'MR S1 #3', // draft
      'MR S1 #3', // activation
    ]);
    await propose({ index: 0.97, statement: STATEMENT });
    expect(audits.at(-1)?.after).not.toHaveProperty('market_review_ref');
  });

  it('NEW-1: a stored per-source `applies_to` is dropped; all five sources move', async () => {
    const { prosperity } = await setup();
    expect(
      upgradeStoredProsperity({
        ...PROSPERITY_DEFAULTS,
        applies_to: ['match'],
      }),
    ).toEqual(PROSPERITY_DEFAULTS);
    for (const source of PROSPERITY_SOURCES) {
      await expect(prosperity.indexFor(source)).resolves.toMatchObject({
        index: 1,
      });
    }
  });

  it('multiplies in integer basis points and floors (G-12)', async () => {
    expect(
      applyRate(18, { index: 1.1, index_bp: 11_000, fine_tune_bp: 10_000 }),
    ).toBe(19);
    expect(
      applyRate(20, { index: 1.05, index_bp: 10_500, fine_tune_bp: 10_000 }),
    ).toBe(21);
    expect(
      applyRate(3, { index: 1.05, index_bp: 10_500, fine_tune_bp: 10_000 }),
    ).toBe(3);
    expect(
      applyRate(20, { index: 0.95, index_bp: 9_500, fine_tune_bp: 11_000 }),
    ).toBe(20);
    const { prosperity, config } = await setup();
    // NEW-1: no per-source `applies_to` any more (one global multiplier).
    await expect(
      config.createDraft('prosperity', {
        ...PROSPERITY_DEFAULTS,
        applies_to: ['match'],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(prosperity.apply(18, 'match')).resolves.toMatchObject({
      granted: 18,
    });
  });
});

/** BF61 A2-I1 / A2-I4 (Ashish 2026-12-14; Tycoon #14, #15). */
describe('ProsperityService BF61', () => {
  const HOTFIX = {
    statement: STATEMENT,
    emergency: true,
    disclosure: DISCLOSURE,
    category: 'exploit' as const,
  };
  const hours = (h: number) => h * 60 * 60 * 1000;

  it('I1: after the 1.00 → 0.95 hotfix, a ROLL BACK to 1.00 (+5.26 %) goes live as an emergency change', async () => {
    const { prosperity, propose, now } = await setup();
    await propose({ index: 0.95, ...HOTFIX });
    now.value = new Date(now.value.getTime() + hours(2));

    const back = await propose({ index: 1, ...HOTFIX });
    const changes = back.payload.changes;
    expect(changes.map((c) => c.index)).toEqual([0.95, 1]);
    expect(changes[1].emergency).toBe(true);
    await expect(prosperity.indexFor('match')).resolves.toMatchObject({
      index: 1,
      index_bp: 10_000,
    });
  });

  it('I1: any other value keeps the ±5 % step (0.95 → 1.01 refused)', async () => {
    const { prosperity, propose, now } = await setup();
    await propose({ index: 0.95, ...HOTFIX });
    now.value = new Date(now.value.getTime() + hours(2));
    const err = await prosperity
      .proposeIndex({ index: 1.01, ...HOTFIX })
      .catch((e: unknown) => e);
    expect(codeOf(err)).toBe('PROSPERITY_STEP_TOO_LARGE');
  });

  it('I1: the roll back is still an emergency change (disclosure, exploit); the season path keeps ±5 %', async () => {
    const { prosperity, propose, now } = await setup();
    await propose({ index: 0.95, ...HOTFIX });
    now.value = new Date(now.value.getTime() + hours(2));

    const noDisclosure = await prosperity
      .proposeIndex({ ...HOTFIX, index: 1, disclosure: null })
      .catch((e: unknown) => e);
    expect(codeOf(noDisclosure)).toBe('PROSPERITY_DISCLOSURE_REQUIRED');

    const atBoundary = await prosperity
      .proposeIndex({ index: 1, statement: STATEMENT })
      .catch((e: unknown) => e);
    expect(codeOf(atBoundary)).toBe('PROSPERITY_STEP_TOO_LARGE');
  });

  it('I1: no roll back past ±5 % when the last change in force was not an emergency', async () => {
    const { prosperity, propose, now } = await setup();
    await propose({ index: 0.95, statement: STATEMENT }); // Season 2 start
    now.value = new Date('2027-02-10T00:00:00Z');
    const err = await prosperity
      .proposeIndex({ index: 1, ...HOTFIX })
      .catch((e: unknown) => e);
    expect(codeOf(err)).toBe('PROSPERITY_STEP_TOO_LARGE');
  });

  it('I1: rollbackTarget = the index before the last emergency change, else null', () => {
    const at = (iso: string, index: number, emergency: boolean) => ({
      index,
      effective_from: iso,
      emergency,
      statement: STATEMENT,
      disclosure: emergency ? DISCLOSURE : null,
    });
    expect(rollbackTarget([])).toBeNull();
    expect(rollbackTarget([at('2027-01-10T12:00:00Z', 0.95, true)])).toBe(1);
    expect(
      rollbackTarget([
        at(SEASON_2_START, 1.05, false),
        at('2027-02-10T00:00:00Z', 1, true),
      ]),
    ).toBe(1.05);
    expect(rollbackTarget([at(SEASON_2_START, 1.05, false)])).toBeNull();
  });

  it('I1: history stays immutable (PROSPERITY_HISTORY_IMMUTABLE)', async () => {
    const { config, propose, now } = await setup();
    await propose({ index: 0.95, ...HOTFIX });
    now.value = new Date(now.value.getTime() + hours(2));
    const live = structuredClone(
      (await config.getActive('prosperity')).payload,
    );
    live.changes = []; // "roll back" by deleting the hotfix
    await expect(config.createDraft('prosperity', live)).rejects.toMatchObject({
      response: { code: 'PROSPERITY_HISTORY_IMMUTABLE' },
    });
  });

  it('I4: the server stamps an emergency start at save (T) and again at go-live (T + 3.5 h)', async () => {
    const { config, prosperity, now } = await setup();
    const opened = new Date(now.value.getTime() - hours(1)).toISOString();
    const saved = now.value;
    const draft = await config.createDraft(
      'prosperity',
      {
        ...PROSPERITY_DEFAULTS,
        changes: [{ index: 0.95, effective_from: opened, ...HOTFIX }],
      },
      { reason: 'test' },
    );
    expect(draft.payload.changes[0].effective_from).toBe(saved.toISOString());

    now.value = new Date(saved.getTime() + hours(3.5));
    const live = await config.activate('prosperity', draft.version);
    const start = live.payload.changes[0].effective_from;
    expect(start).toBe(now.value.toISOString());
    expect((await config.entry('prosperity', draft.version)).payload).toEqual(
      live.payload,
    );
    // Before go-live the index was still 1.00.
    const changes = (await config.getActive('prosperity', { fresh: true }))
      .payload.changes;
    expect(changes[0].effective_from).toBe(start);
    expect(indexAt(changes, new Date(saved.getTime() + hours(1)))).toBe(1);
    await expect(prosperity.indexFor('match')).resolves.toMatchObject({
      index: 0.95,
    });
  });

  it('I4: validate (check) stamps too, so a form opened an hour ago passes', async () => {
    const { config, now } = await setup();
    const future = new Date(now.value.getTime() + hours(1)).toISOString();
    const next = await config.check('prosperity', {
      ...PROSPERITY_DEFAULTS,
      changes: [{ index: 0.95, effective_from: future, ...HOTFIX }],
    });
    expect(next.changes[0].effective_from).toBe(now.value.toISOString());
  });

  it('I4: a season-boundary change keeps its start', async () => {
    const { config } = await setup();
    const draft = await config.createDraft('prosperity', {
      ...PROSPERITY_DEFAULTS,
      changes: [
        {
          index: 1.05,
          effective_from: SEASON_2_START,
          emergency: false,
          statement: STATEMENT,
          disclosure: null,
        },
      ],
    });
    expect(draft.payload.changes[0].effective_from).toBe(SEASON_2_START);
  });
});
