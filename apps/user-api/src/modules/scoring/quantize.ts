/**
 * Contract v1 quantisation. Unity must match these exactly; C# must use
 * `Math.Floor(x + 0.5)`, never `Math.Round` (banker's rounding).
 */

/** Round half up for the non-negative values used here. */
export function roundHalfUp(x: number): number {
  return Math.floor(x + 0.5);
}

/** Horizontal speed in 0.1 km/h from velocity in cm/s (1 cm/s = 0.36 dkmh). */
export function speedDkmh(vx: number, vz: number): number {
  return roundHalfUp(Math.sqrt(vx * vx + vz * vz) * 0.36);
}

/**
 * Slip angle in 0.1° (0–1800) between the car's forward vector
 * `(sin yaw, cos yaw)` and the horizontal velocity. Unity: Y is up,
 * yaw is heading around Y in centi-degrees. 0 when |v| < 1 cm/s.
 */
export function slipDdeg(vx: number, vz: number, yawCdeg: number): number {
  const speed = Math.sqrt(vx * vx + vz * vz);
  if (speed < 1) return 0;
  const yaw = ((yawCdeg / 100) * Math.PI) / 180;
  const dot = (Math.sin(yaw) * vx + Math.cos(yaw) * vz) / speed;
  const deg = (Math.acos(Math.min(1, Math.max(-1, dot))) * 180) / Math.PI;
  return roundHalfUp(deg * 10);
}
