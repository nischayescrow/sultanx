import { BadRequestException } from '@nestjs/common';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from './config.service';
import { PROSPERITY_DEFAULTS } from './keys/prosperity.schema';
import { applyRate, ProsperityService } from './prosperity.service';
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
  const clock = new ClockService();
  const now = { value: new Date('2027-01-10T12:00:00Z') };
  jest.spyOn(clock, 'now').mockImplementation(() => now.value);
  const redis = fakeRedis();
  const config = new RemoteConfigService(
    new InMemoryConfigEntries() as never,
    new InMemoryConfigSnapshots() as never,
    redis.service as never,
    redis.client as never,
    { record: async () => undefined } as never,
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
  return { clock, now, config, prosperity, propose };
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
      .proposeIndex({ index: 0.95, statement: STATEMENT, emergency: true })
      .catch((e: unknown) => e);
    expect(codeOf(err)).toBe('PROSPERITY_DISCLOSURE_REQUIRED');

    await propose({
      index: 0.95,
      statement: STATEMENT,
      emergency: true,
      disclosure: DISCLOSURE,
    });
    await expect(prosperity.indexFor('mission')).resolves.toMatchObject({
      index: 0.95,
    });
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
    const draft = await config.createDraft('prosperity', {
      ...PROSPERITY_DEFAULTS,
      applies_to: ['match'],
    });
    await config.activate('prosperity', draft.version);
    await expect(prosperity.apply(18, 'match')).resolves.toMatchObject({
      granted: 18,
    });
  });
});
