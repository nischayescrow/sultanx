import { crewRankXpGrant } from './crew-rank-xp-grant';

describe('crewRankXpGrant', () => {
  it('adds the full positive delta under the cap', () => {
    expect(crewRankXpGrant(10, 25, 100)).toBe(25);
  });

  it('grants only the room left under the cap', () => {
    expect(crewRankXpGrant(90, 25, 100)).toBe(10);
  });

  it('grants nothing once the member is at the cap', () => {
    expect(crewRankXpGrant(100, 25, 100)).toBe(0);
    expect(crewRankXpGrant(140, 25, 100)).toBe(0);
  });

  it('reduces a loss only down to zero', () => {
    expect(crewRankXpGrant(40, -15, 100)).toBe(-15);
    expect(crewRankXpGrant(10, -30, 100)).toBe(-10);
    expect(crewRankXpGrant(0, -30, 100)).toBe(0);
    expect(crewRankXpGrant(-10, -15, 100)).toBe(0);
  });

  it('ignores a zero delta', () => {
    expect(crewRankXpGrant(40, 0, 100)).toBe(0);
  });

  it('treats cap 0 as uncapped for a gain', () => {
    expect(crewRankXpGrant(5000, 40, 0)).toBe(40);
  });
});
