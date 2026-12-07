import { carHolder, OPEN, pruneCars } from './club-cars';

describe('Drift Club car keys (Rules #22–28)', () => {
  const A = '1000000001';
  const B = '1000000002';
  const C = '1000000003';
  const room = (...p: [string, string][]) => new Map(p);

  it('own car defaults to its owner, a spawn car to open', () => {
    expect(carHolder({}, `home:${A}`)).toBe(A);
    expect(carHolder({}, 'grab:3')).toBe(OPEN);
    expect(carHolder({ 'c:grab:3': B }, 'grab:3')).toBe(B);
  });

  it('keeps everything while the same Captains are in on the same tickets', () => {
    const f = {
      [`v:${A}`]: 't1',
      [`v:${B}`]: 't2',
      'c:grab:3': B,
      [`k:${B}`]: 'grab:3',
      'd:grab:3': B,
      [`c:home:${B}`]: OPEN,
    };
    expect(pruneCars(f, room([A, 't1'], [B, 't2']))).toEqual(f);
  });

  it('a Captain who left: the spawn car opens, the seat frees, their own car goes', () => {
    const f = {
      [`v:${A}`]: 't1',
      [`v:${C}`]: 't3',
      'c:grab:3': C,
      [`k:${C}`]: 'grab:3',
      'd:grab:3': C,
      [`c:home:${C}`]: OPEN,
      [`d:home:${A}`]: C,
    };
    expect(pruneCars(f, room([A, 't1']))).toEqual({
      [`v:${A}`]: 't1',
      'c:grab:3': OPEN,
    });
  });

  it("a Captain back on a new ticket gets their own car's key again (#28)", () => {
    const f = {
      [`v:${A}`]: 't1',
      [`v:${B}`]: 't2',
      [`c:home:${A}`]: B,
      [`k:${B}`]: `home:${A}`,
      [`d:home:${A}`]: B,
      [`k:${A}`]: 'grab:3',
      'c:grab:3': A,
    };
    const out = pruneCars(f, room([A, 't9'], [B, 't2']));
    expect(out).toEqual({
      [`v:${A}`]: 't9',
      [`v:${B}`]: 't2',
      'c:grab:3': OPEN,
    });
    expect(carHolder(out, `home:${A}`)).toBe(A);
  });

  it('a Captain seen for the first time starts clean (entries from before have no visit)', () => {
    const f = { [`c:home:${A}`]: B, [`k:${A}`]: 'grab:1', 'c:grab:1': A };
    expect(pruneCars(f, room([A, 't1'], [B, 't2']))).toEqual({
      [`v:${A}`]: 't1',
      [`v:${B}`]: 't2',
      'c:grab:1': OPEN,
    });
  });

  it("drops a present Captain's key to a car that left with its owner", () => {
    const f = {
      [`v:${B}`]: 't2',
      [`v:${C}`]: 't3',
      [`c:home:${C}`]: B,
      [`k:${B}`]: `home:${C}`,
      [`c:home:${B}`]: OPEN,
    };
    expect(pruneCars(f, room([B, 't2']))).toEqual({
      [`v:${B}`]: 't2',
      [`c:home:${B}`]: OPEN,
    });
  });
  it('a passenger seat goes with a Captain who left, or with the car of an owner who left (#39–47)', () => {
    const f = {
      [`v:${A}`]: 't1',
      [`v:${B}`]: 't2',
      [`d:home:${A}`]: A,
      [`p:home:${A}`]: C,
      [`p:home:${C}`]: B,
      [`p:grab:2`]: B,
    };
    expect(pruneCars(f, room([A, 't1'], [B, 't2']))).toEqual({
      [`v:${A}`]: 't1',
      [`v:${B}`]: 't2',
      [`d:home:${A}`]: A,
      [`p:grab:2`]: B,
    });
  });
});
