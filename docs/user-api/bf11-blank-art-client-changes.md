# BF11 · Empty photo / photo frame placeholder: client changes

Backend branch `gdd-build`. Source: GDD Garage System › Starter Loadout + Equip Slots (2026-11-24): an empty Photo /
Photo Frame slot shows the **default blank image (grey photo + plain frame), set in the admin panel**. It is a
placeholder, not an item: no item ID, not in inventory, not sold, not listed in the Garage grid. Same placeholder in the
Garage, Mini-Card and Profile Card. Nothing is renamed or removed; one config key and one field per read are new.

Rules:

- The equipped ids do **not** change: an empty photo / photo frame is still `-1` on the profile and friend cards and
  `null` on the Garage loadout (BF10). Asset `0` is a real item (BF9).
- For an empty slot the client draws the art named by the read's `blank_art` (`blankArt` on the loadout). For an owned
  item it draws that item, as before.
- The values are **art keys** the client resolves to art it ships (like `popups.items[].art`). An unknown key falls back
  to the client's default placeholder. The client never hard-codes which key is active.
- The placeholder is never added to the inventory list, the Garage grid, the Store or any owned count.

## 1. Config key `starter` (admin, Design or Admin)

Edited with the generic config API (`GET /config/admin/starter`, `POST /config/admin/starter/validate`,
`POST /config/admin/starter/drafts`, `POST /config/admin/starter/versions/:version/activate`, `POST
/config/admin/starter/rollback`; no admin board yet, Ashish §38 asked which screen holds it). Seeded at boot as
version 1.

```json
{ "blank_photo": "string", "blank_frame": "string" }
```

```json
{ "blank_photo": "grey_photo", "blank_frame": "plain_frame" }
```

Each value: lower case letters, digits, `_ - .`, 1–64 characters. Anything else, an unknown field or a missing field is
refused with `CONFIG_INVALID`.

## 2. `GET /profile/:playerId` (SOC-01 Mini-Card, SOC-02 / SOC-03, LOB-01 card)

New field next to the ids:

```json
{ "photo_id": "number", "photo_frame_id": "number", "name_frame_id": "number",
  "blank_art": { "photo": "string", "photo_frame": "string" } }
```

```json
{ "photo_id": -1, "photo_frame_id": -1, "name_frame_id": 10,
  "blank_art": { "photo": "grey_photo", "photo_frame": "plain_frame" } }
```

## 3. Friend cards (SOC-09 rows, requests, Recent, search, SET-13 blocked list, room players / Spectate)

Every friend card gets the same `blank_art` object: `GET /friends`, `GET /friends/requests`, `GET /friends/recent`,
`GET /friends/search`, `GET /friends/blocks`, `GET /friend-req/friend/requests`, and the room player / invite sender
cards of `/custom-rooms` (`RoomPlayer` is a friend card).

```json
{ "player_id": "3465054133", "username": "Guest#0043951", "photo_id": -1, "photo_frame_id": -1, "name_frame_id": 10,
  "blank_art": { "photo": "grey_photo", "photo_frame": "plain_frame" }, "level": 1 }
```

## 4. `GET /inventory/user/loadout` (Garage)

New object next to `identity` (camelCase like the rest of the loadout):

```json
{ "identity": { "photo": "number|null", "photoFrame": "number|null" },
  "blankArt": { "photo": "string", "photoFrame": "string" } }
```

```json
{ "identity": { "character": 0, "photo": null, "photoFrame": null, "nameFrame": 10, "title": 46 },
  "blankArt": { "photo": "grey_photo", "photoFrame": "plain_frame" } }
```

## Unity checklist

- [ ] Parse `blank_art` (profile, friend card, room player) and `blankArt` (loadout); keep the last keys received.
- [ ] Photo `-1` / `null` → the blank photo art; photo frame `-1` / `null` → the plain frame art, on every surface that
      draws a Captain's photo: Garage (Identity tiles, showcase card, Rename mini card), SOC-01, SOC-02 / 03, LOB-01,
      Friends rows / search / requests, SOC-19 Spectate.
- [ ] Name frame and title are never empty (NFR-S01 / TTL-S01 are equipped at account creation); no placeholder there.
- [ ] Never list the placeholder in the Garage grid or count it as owned.
- [ ] Unknown art key → the shipped default placeholder.
