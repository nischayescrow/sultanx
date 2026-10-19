import { roundHalfUp, slipDdeg, speedDkmh } from './quantize';

describe('contract v1 quantisation', () => {
  it("rounds half up, unlike banker's rounding", () => {
    expect(roundHalfUp(0.5)).toBe(1);
    expect(roundHalfUp(1.5)).toBe(2);
    expect(roundHalfUp(2.5)).toBe(3);
    expect(roundHalfUp(2.4999)).toBe(2);
  });

  it('converts cm/s to 0.1 km/h on the horizontal plane', () => {
    expect(speedDkmh(0, 0)).toBe(0);
    expect(speedDkmh(0, 1000)).toBe(360); // 10 m/s = 36.0 km/h
    expect(speedDkmh(3000, 4000)).toBe(1800); // 50 m/s = 180.0 km/h
    expect(speedDkmh(0, 4167)).toBe(1500); // 1500.12 → 150.0 km/h
    expect(speedDkmh(0, 1111)).toBe(400); // 399.96 → 40.0 km/h
  });

  it('measures slip between heading and velocity in 0.1°', () => {
    // Heading +z (yaw 0).
    expect(slipDdeg(0, 1000, 0)).toBe(0);
    expect(slipDdeg(1000, 0, 0)).toBe(900);
    expect(slipDdeg(0, -1000, 0)).toBe(1800);
    expect(slipDdeg(1000, 1000, 0)).toBe(450);
    // Slip is unsigned: left and right give the same angle.
    expect(slipDdeg(-1000, 1000, 0)).toBe(450);
    // Heading +x (yaw 90°) moving along +z = 90° slip.
    expect(slipDdeg(0, 1000, 9000)).toBe(900);
    // Below 1 cm/s there is no direction, so no slip.
    expect(slipDdeg(0, 0.5, 9000)).toBe(0);
  });
});
