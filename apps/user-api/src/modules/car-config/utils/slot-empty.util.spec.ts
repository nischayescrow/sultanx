import {
  EMPTY_SLOT,
  bf9RowUpgrade,
  isPreBf9Row,
  normalizeSlotRequest,
  readSlot,
  slotForClient,
  toStoredSlot,
} from './slot-empty.util';

describe('BF9 per-car slot "empty" helpers', () => {
  const ownsTrail0 = { ownDriftTails: [{ assetId: 0 }] };

  it('stores a whole asset id >= 0, else null', () => {
    expect(toStoredSlot(0)).toBe(0);
    expect(toStoredSlot(12)).toBe(12);
    expect(toStoredSlot(-1)).toBeNull();
    expect(toStoredSlot(null)).toBeNull();
    expect(toStoredSlot(undefined)).toBeNull();
    expect(toStoredSlot(1.5)).toBeNull();
  });

  it('reads null / missing as empty and 0 as the item when it is owned', () => {
    expect(
      readSlot({ eqpDriftTail: null }, 'eqpDriftTail', ownsTrail0),
    ).toBeNull();
    expect(readSlot({}, 'eqpDriftTail', ownsTrail0)).toBeNull();
    expect(readSlot(undefined, 'eqpDriftTail')).toBeNull();
    expect(readSlot({ eqpDriftTail: 0 }, 'eqpDriftTail', ownsTrail0)).toBe(0);
    expect(readSlot({ eqpDriftTail: 7 }, 'eqpDriftTail', ownsTrail0)).toBe(7);
  });

  it('reads an unowned 0 (a pre-BF9 row) as empty; without an inventory 0 stays 0', () => {
    expect(
      readSlot({ eqpUnderglow: 0 }, 'eqpUnderglow', ownsTrail0),
    ).toBeNull();
    expect(readSlot({ eqpUnderglow: 0 }, 'eqpUnderglow')).toBe(0);
  });

  it('sends -1 for empty', () => {
    expect(EMPTY_SLOT).toBe(-1);
    expect(slotForClient({ eqpRims: null }, 'eqpRims')).toBe(-1);
    expect(slotForClient({ eqpDriftTail: 0 }, 'eqpDriftTail', ownsTrail0)).toBe(
      0,
    );
  });

  it('a request empties with null, -1 or an unowned 0, and keeps an owned 0', () => {
    const req: Record<string, unknown> = {
      eqpCarSkins: 0,
      eqpDriftTail: 0,
      eqpUnderglow: 0,
      eqpRims: -1,
      eqpHornSound: null,
      eqpEngineSound: 4,
    };
    normalizeSlotRequest(req, ownsTrail0);
    expect(req).toEqual({
      eqpCarSkins: 0,
      eqpDriftTail: 0,
      eqpUnderglow: null,
      eqpRims: null,
      eqpHornSound: null,
      eqpEngineSound: 4,
    });
    const untouched: Record<string, unknown> = { eqpDecals: [] };
    normalizeSlotRequest(untouched, ownsTrail0);
    expect(untouched).toEqual({ eqpDecals: [] });
  });

  it('a row without the BF9 mark reads its 0s as empty, owned or not', () => {
    expect(isPreBf9Row({})).toBe(true);
    expect(isPreBf9Row(undefined)).toBe(true);
    expect(isPreBf9Row({ slotEmptyNull: true })).toBe(false);
    expect(
      readSlot({ eqpDriftTail: 0 }, 'eqpDriftTail', ownsTrail0, true),
    ).toBeNull();
    expect(
      readSlot({ eqpDriftTail: 4 }, 'eqpDriftTail', ownsTrail0, true),
    ).toBe(4);
  });

  it('a write upgrades a pre-BF9 row: its other 0s become null and it is marked', () => {
    const row = {
      eqpRims: 0,
      eqpDriftTail: 0,
      eqpUnderglow: 3,
      defaultConfig: { eqpHornSound: 0, eqpRims: 5011 },
    };
    expect(bf9RowUpgrade(row, { eqpDriftTail: 0 })).toEqual({
      slotEmptyNull: true,
      eqpRims: null,
      'defaultConfig.eqpHornSound': null,
    });
    expect(bf9RowUpgrade({ ...row, slotEmptyNull: true }, {})).toEqual({});
    expect(bf9RowUpgrade(undefined, {})).toEqual({});
  });
});
