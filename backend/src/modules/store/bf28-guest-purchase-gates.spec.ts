import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

/**
 * BF28 · Authentication #5 (Ashish §54 #7): guests can earn and spend Royal
 * Coins in the Store without linking; a link ("Sign up") is needed only
 * before RG, subscription or Battle Pass purchases and RG plate-auction bids
 * (Number Plate Economy #15). The gates themselves are tested behaviourally
 * in iap / subscription / battle-pass / plate-auction specs and the M17 e2e
 * buys with RC as a guest; this pins where the gate may and may not live.
 * TC-827 (QA Wave 1): the RC carve-out is the only exception to "link before
 * any purchase", so an RG spend in the Store (items, plates, rename cards,
 * rentals, Event Sets) needs a sign-up too: one gate in the shared purchase
 * pipeline, RG only.
 */
const MODULES = join(__dirname, '..');
const read = (rel: string) => readFileSync(join(MODULES, rel), 'utf8');
/** Every non-test .ts file under `dir`, subfolders included. */
const sources = (dir: string): string[] =>
  readdirSync(join(MODULES, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? sources(join(dir, e.name))
      : e.name.endsWith('.ts') && !e.name.endsWith('.spec.ts')
        ? [read(join(dir, e.name))]
        : [],
  );
const GATE = /guest_must_link|GUEST_MUST_LINK/;

describe('BF28 · guest purchase gates (Authentication #5)', () => {
  it.each([
    ['RG packs', 'iap/iap.service.ts'],
    ['subscriptions', 'iap/subscription.service.ts'],
    ['Battle Pass', 'battle-pass/battle-pass.service.ts'],
    ['RG plate-auction bids', 'plate-auction/plate-auction.service.ts'],
  ])('%s refuse an unlinked guest (guest_must_link)', (_name, file) => {
    expect(read(file)).toMatch(GATE);
  });

  it('the Store (M17) gates guests on RG spends only: RC purchases go through', () => {
    const store = sources('store');
    expect(store.length).toBeGreaterThan(10);
    const gated = store.filter((src) => GATE.test(src));
    // One place: the shared spend pipeline, behind `currency === 'RG'`.
    expect(gated).toHaveLength(1);
    expect(gated[0]).toMatch(/class StorePurchaseService/);
    expect(gated[0]).toMatch(
      /draft\.currency === 'RG' && !\(await this\.accountLinked\(draft\.userId\)\)/,
    );
    expect(read('store/purchase/store-purchase.service.ts')).toMatch(GATE);
  });

  it('Plate Drop Day buys are not an auction bid: no gate of their own (RG goes through the pipeline gate)', () => {
    for (const src of sources('plates')) expect(src).not.toMatch(GATE);
  });
});
