/**
 * The room's car hash (`club:cars:<room>:<epoch>`, Drift Club Rules #22–28):
 * - `c:<car>` who holds the car's key (`-` = open); a Captain's own car
 *   `home:<playerId>` defaults to its owner, a spawn car `grab:<slot>` to open;
 * - `k:<playerId>` the one car whose key the Captain holds (#24);
 * - `d:<car>` the Captain in the driver seat;
 * - `p:<car>` the Captain in the passenger seat (one per car, #39);
 * - `v:<playerId>` the ticket (visit) the Captain's entries belong to.
 */
export type CarFields = Record<string, string>;

/** An open car (nobody holds its key). */
export const OPEN = '-';

/** Who holds the car's key: its stored holder, else the owner of a Captain's own car, else open. */
export function carHolder(f: CarFields, car: string): string {
  return f[`c:${car}`] ?? (car.startsWith('home:') ? car.slice(5) : OPEN);
}

/**
 * The hash as it stands for the Captains in the room now (`visits`: Player ID
 * → ticket id). A Captain who left, or came back on a new ticket, keeps no
 * key and no seat (#28, #27 leave-and-rejoin): a car they held opens again
 * (#22, #26) and their own car's entries go with them, so it is theirs again
 * next visit. A key whose car the Captain no longer holds is dropped.
 */
export function pruneCars(
  f: CarFields,
  visits: ReadonlyMap<string, string>,
): CarFields {
  const gone = (p: string): boolean =>
    !visits.has(p) || f[`v:${p}`] !== visits.get(p);
  const goneCar = (car: string): boolean =>
    car.startsWith('home:') && gone(car.slice(5));
  const out: CarFields = {};
  for (const [field, value] of Object.entries(f)) {
    const kind = field.slice(0, 2);
    const id = field.slice(2);
    if (kind === 'c:') {
      if (goneCar(id)) continue;
      out[field] = value !== OPEN && gone(value) ? OPEN : value;
    } else if (kind === 'd:' || kind === 'p:') {
      if (!goneCar(id) && !gone(value)) out[field] = value;
    } else if (kind === 'k:') {
      if (!gone(id)) out[field] = value;
    }
  }
  for (const [p, ticket] of visits) out[`v:${p}`] = ticket;
  for (const p of visits.keys()) {
    const car = out[`k:${p}`];
    if (car !== undefined && carHolder(out, car) !== p) delete out[`k:${p}`];
  }
  return out;
}
