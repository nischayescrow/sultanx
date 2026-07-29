/**
 * Full garage smoke: grant one catalog asset per inventory category, then equip
 * and mark-seen every field, then drive every car-config accessory slot.
 * Usage: node --env-file=.env scripts/garage-smoke.mjs
 */
import { MongoClient } from 'mongodb';

const BASE = `http://localhost:${process.env.PORT || 5000}`;

/** Mirrors INVENTORY_FIELDS: [assetType, resOwn, resEqp, carSlot, slots]. */
const FIELDS = [
  ['character', 'owned_character', 'equipped_character'],
  ['photo', 'owned_avatars', 'equipped_avatar'],
  ['photo_frame', 'owned_avatarFrame', 'equipped_avatarFrame'],
  ['name_card', 'owned_nameCards', 'equipped_nameCard'],
  ['name_frame', 'owned_nameFrame', 'equipped_nameFrame'],
  ['player_title', 'owned_titles', 'equipped_title'],
  ['title', 'owned_playerTitles', 'equipped_playerTitle'],
  ['badge', 'owned_badges', 'equipped_badges', null, [1, 2, 3]],
  ['emote', 'owned_playerEmotes', 'equipped_playerEmotes', null, [1, 2, 3, 4, 5]],
  ['post_match_stamp', 'owned_victorySprays', 'equipped_victorySpray'],
  ['companion', 'owned_companions', 'equipped_companion'],
  ['car_model', 'owned_cars', 'equipped_car'],
  ['car_skin', 'ownCarSkins', null, 'eqpCarSkins'],
  ['rim', 'ownRims', null, 'eqpRims'],
  ['decal', 'ownDecals', null, 'eqpDecals'],
  ['exhaust_fx', 'owned_exhaustFx', null, 'eqpExhaustFx'],
  ['neon_underglow', 'owned_underglows', null, 'eqpUnderglow'],
  ['number_plate_decoration', 'owned_plateDecos', null, 'eqpPlateDeco'],
  ['number_plate_number', 'owned_plateNumbers', null, 'eqpPlateNumber'],
  ['drift_trail', 'owned_driftTails', null, 'eqpDriftTail'],
  ['engine_sound_pack', 'owned_engineSounds', null, 'eqpEngineSound'],
  ['horn_sound', 'owned_hornSounds', null, 'eqpHornSound'],
];

const results = [];
const record = (step, pass, detail = '') =>
  results.push({ step, pass, detail });

async function req(path, { method = 'GET', token, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let parsed = text;
  try {
    parsed = JSON.parse(text);
  } catch {}

  return { status: res.status, body: parsed };
}

async function loadCatalog() {
  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  const docs = await client
    .db()
    .collection('assetData')
    .find({}, { projection: { assetType: 1, assetId: 1, metaData: 1 } })
    .toArray();
  await client.close();

  const byType = new Map();
  for (const doc of docs) {
    if (!byType.has(doc.assetType)) byType.set(doc.assetType, []);
    byType.get(doc.assetType).push({
      assetId: doc.assetId,
      parentAssetId: doc.metaData?.parentAssetId,
    });
  }
  for (const list of byType.values()) list.sort((a, b) => a.assetId - b.assetId);

  return byType;
}

/**
 * Assets already in the default inventory cannot prove `isNew`, so prefer
 * catalog ids the player does not own yet. Categories with no catalog rows fall
 * back to synthetic ids: ownership and equipping still work, only the resolved
 * assetName comes back empty.
 */
function pickAssets(catalog, baseline) {
  const picked = new Map();
  const synthetic = new Set();
  const cars = catalog.get('car_model') ?? [];
  const skins = catalog.get('car_skin') ?? [];

  // Prefer a car that has at least one compatible skin, so the carBound check is exercised.
  const carWithSkin = cars.find((car) =>
    skins.some((skin) => skin.parentAssetId === car.assetId),
  );
  const targetCar = carWithSkin ?? cars[0];

  let syntheticId = 9000;

  for (const [type, resOwn, , , slots] of FIELDS) {
    const alreadyOwned = new Set(flat(baseline, resOwn));
    const list = catalog.get(type) ?? [];
    const want = slots ? slots.length : 2;

    if (type === 'car_model') {
      picked.set(type, targetCar ? [targetCar.assetId] : []);
      continue;
    }

    if (type === 'car_skin') {
      const fits = skins.filter((s) => s.parentAssetId === targetCar?.assetId);
      const wrong = skins.find(
        (s) =>
          s.parentAssetId !== undefined &&
          s.parentAssetId !== targetCar?.assetId,
      );
      picked.set(type, fits.slice(0, 1).map((s) => s.assetId));
      if (wrong) picked.set('__incompatible_skin', [wrong.assetId]);
      continue;
    }

    const fresh = list
      .map((a) => a.assetId)
      .filter((id) => !alreadyOwned.has(id))
      .slice(0, want);

    if (fresh.length >= want) {
      picked.set(type, fresh);
      continue;
    }

    const ids = [...fresh];
    while (ids.length < want) ids.push(syntheticId++);
    picked.set(type, ids);
    synthetic.add(type);
  }

  return { picked, synthetic, targetCar: targetCar?.assetId };
}

const flat = (data, key) => {
  const value = data?.[key];
  if (!Array.isArray(value)) return [];
  return value.map((item) => item.assetId);
};

async function main() {
  const catalog = await loadCatalog();
  console.log(
    'Catalog types found:',
    [...catalog.entries()]
      .map(([t, l]) => `${t}(${l.length})`)
      .sort()
      .join(' '),
  );

  const login = await req('/auth/login/guest', {
    method: 'POST',
    body: { auth_id: `garage-smoke-${Date.now()}` },
  });
  const token = login.body.access_token;
  const userId = JSON.parse(
    Buffer.from(token.split('.')[1], 'base64url').toString('utf8'),
  ).user_id;

  const baseline = (await req('/inventory/user', { token })).body.data;
  const { picked, synthetic, targetCar } = pickAssets(catalog, baseline);

  console.log(`Logged in ${userId}; target car ${targetCar}`);
  console.log(
    `Synthetic ids used (no catalog rows): ${[...synthetic].join(', ') || 'none'}\n`,
  );

  // ---------- grants ----------
  for (const [type, resOwn] of FIELDS) {
    const ids = picked.get(type) ?? [];
    if (!ids.length) {
      record(`grant ${type}`, null, 'no catalog asset');
      continue;
    }

    for (const assetId of ids) {
      const res = await req('/game-data-trxn/create', {
        method: 'POST',
        token,
        body: {
          userId,
          source: 2,
          assetName: { en: `smoke ${type} ${assetId}` },
          assetType: type,
          assetId,
          quantity: 1,
          transactionType: 1,
        },
      });
      if (res.status !== 201) {
        record(`grant ${type}:${assetId}`, false, JSON.stringify(res.body));
      }
    }
    record(`grant ${type} -> ${resOwn}`, true, ids.join(','));
  }

  // ---------- owned lists after grant ----------
  let inv = (await req('/inventory/user', { token })).body.data;

  for (const [type, resOwn] of FIELDS) {
    const ids = picked.get(type) ?? [];
    if (!ids.length) continue;

    const ownedBefore = new Set(flat(baseline, resOwn));
    const owned = flat(inv, resOwn);
    const missing = ids.filter((id) => !owned.includes(id));
    const items = (inv[resOwn] ?? []).filter((i) => ids.includes(i.assetId));
    const named = items.every((i) => typeof i.assetName === 'string');

    // Only newly granted assets must come back flagged as new.
    const notFlagged = items
      .filter((i) => !ownedBefore.has(i.assetId) && i.isNew !== true)
      .map((i) => i.assetId);

    record(
      `owned ${resOwn}`,
      missing.length === 0 && named && notFlagged.length === 0,
      missing.length
        ? `missing ${missing}`
        : notFlagged.length
          ? `isNew not set for ${notFlagged}`
          : `${items.length} item(s)${synthetic.has(type) ? ', synthetic ids' : ''}`,
    );
  }

  // ---------- equip every global field ----------
  for (const [type, resOwn, resEqp, , slots] of FIELDS) {
    if (!resEqp) continue;
    const ids = picked.get(type) ?? [];
    if (!ids.length) continue;

    if (slots) {
      const payload = {};
      slots.forEach((slot, i) => {
        if (ids[i] !== undefined) payload[slot] = ids[i];
      });

      const res = await req('/inventory/user/update', {
        method: 'PATCH',
        token,
        body: { [resEqp]: payload },
      });
      record(
        `equip ${resEqp} slots ${Object.keys(payload)}`,
        res.status === 200,
        res.status === 200 ? '' : JSON.stringify(res.body),
      );
    } else {
      const res = await req('/inventory/user/update', {
        method: 'PATCH',
        token,
        body: { [resEqp]: ids[0] },
      });
      record(
        `equip ${resEqp}=${ids[0]}`,
        res.status === 200,
        res.status === 200 ? '' : JSON.stringify(res.body),
      );
    }
  }

  // ---------- verify equipped state ----------
  inv = (await req('/inventory/user', { token })).body.data;

  for (const [type, , resEqp, , slots] of FIELDS) {
    if (!resEqp) continue;
    const ids = picked.get(type) ?? [];
    if (!ids.length) continue;

    if (slots) {
      const container = inv[resEqp] ?? {};
      const ok = slots.every((slot, i) =>
        ids[i] === undefined
          ? true
          : container[slot]?.assetId === ids[i],
      );
      record(
        `verify ${resEqp}`,
        ok,
        JSON.stringify(
          Object.fromEntries(
            Object.entries(container).map(([s, v]) => [s, v?.assetId ?? null]),
          ),
        ),
      );
    } else {
      record(
        `verify ${resEqp}`,
        inv[resEqp]?.assetId === ids[0],
        `got ${inv[resEqp]?.assetId ?? 'null'}`,
      );
    }
  }

  // ---------- markSeen every owned key ----------
  const markSeen = {};
  for (const [type, resOwn] of FIELDS) {
    const ids = picked.get(type) ?? [];
    if (ids.length) markSeen[resOwn] = ids;
  }

  const seenRes = await req('/inventory/user/update', {
    method: 'PATCH',
    token,
    body: { markSeen },
  });
  record(
    `markSeen ${Object.keys(markSeen).length} categories`,
    seenRes.status === 200,
    seenRes.status === 200 ? '' : JSON.stringify(seenRes.body),
  );

  inv = (await req('/inventory/user', { token })).body.data;
  const stillNew = [];
  for (const [resOwn, ids] of Object.entries(markSeen)) {
    for (const item of inv[resOwn] ?? []) {
      if (ids.includes(item.assetId) && item.isNew) {
        stillNew.push(`${resOwn}:${item.assetId}`);
      }
    }
  }
  record(
    'markSeen cleared isNew everywhere',
    stillNew.length === 0,
    stillNew.join(',') || 'all false',
  );

  // ---------- car-config: every accessory slot ----------
  const loadout = {};
  for (const [type, , , carSlot] of FIELDS) {
    if (!carSlot) continue;
    const ids = picked.get(type) ?? [];
    if (!ids.length) continue;
    loadout[carSlot] = carSlot === 'eqpDecals' ? ids : ids[0];
  }

  const carRes = await req(`/car-config/update/car/${targetCar}`, {
    method: 'PATCH',
    token,
    body: loadout,
  });
  record(
    `car-config ${Object.keys(loadout).length} slots on car ${targetCar}`,
    carRes.status === 200,
    carRes.status === 200
      ? JSON.stringify(loadout)
      : JSON.stringify(carRes.body),
  );

  inv = (await req('/inventory/user', { token })).body.data;
  const carEntry = (inv.owned_cars ?? []).find((c) => c.assetId === targetCar);
  const slotMismatch = Object.entries(loadout).filter(([slot, want]) =>
    Array.isArray(want)
      ? JSON.stringify(carEntry?.[slot]) !== JSON.stringify(want)
      : carEntry?.[slot] !== want,
  );
  record(
    'car loadout echoed in owned_cars',
    slotMismatch.length === 0,
    slotMismatch.length
      ? `mismatch ${slotMismatch.map(([s]) => s)}`
      : JSON.stringify(carEntry),
  );

  // ---------- negatives ----------
  const unowned = await req('/inventory/user/update', {
    method: 'PATCH',
    token,
    body: { equipped_character: 999999 },
  });
  record('reject equip of unowned asset', unowned.status === 400, `status ${unowned.status}`);

  const badSlot = await req('/inventory/user/update', {
    method: 'PATCH',
    token,
    body: { equipped_badges: { 9: 1 } },
  });
  record('reject badge slot 9', badSlot.status === 400, `status ${badSlot.status}`);

  const wrongSkin = picked.get('__incompatible_skin')?.[0];
  if (wrongSkin !== undefined) {
    await req('/game-data-trxn/create', {
      method: 'POST',
      token,
      body: {
        userId,
        source: 2,
        assetName: { en: 'smoke wrong skin' },
        assetType: 'car_skin',
        assetId: wrongSkin,
        quantity: 1,
        transactionType: 1,
      },
    });

    const incompat = await req(`/car-config/update/car/${targetCar}`, {
      method: 'PATCH',
      token,
      body: { eqpCarSkins: wrongSkin },
    });
    record(
      `reject skin ${wrongSkin} on car ${targetCar} (compat)`,
      incompat.status === 400,
      `status ${incompat.status}`,
    );
  } else {
    record('reject incompatible skin', null, 'no incompatible skin in catalog');
  }

  const unownedSlot = await req(`/car-config/update/car/${targetCar}`, {
    method: 'PATCH',
    token,
    body: { eqpRims: 999999 },
  });
  record(
    'reject car slot with unowned asset',
    unownedSlot.status === 400,
    `status ${unownedSlot.status}`,
  );

  // ---------- report ----------
  const pad = (s, n) => String(s).padEnd(n);
  console.log(`${pad('STEP', 52)} ${pad('RESULT', 8)} DETAIL`);
  console.log('-'.repeat(110));
  for (const r of results) {
    const mark = r.pass === null ? 'SKIP' : r.pass ? 'PASS' : 'FAIL';
    console.log(`${pad(r.step, 52)} ${pad(mark, 8)} ${r.detail}`);
  }

  const failed = results.filter((r) => r.pass === false);
  const skipped = results.filter((r) => r.pass === null);
  console.log(
    `\n${results.length - failed.length - skipped.length} passed, ${failed.length} failed, ${skipped.length} skipped`,
  );
  if (failed.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
