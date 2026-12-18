# BF80: a week with an earlier car ("a week is never skipped", Store Design #9 / #13)

Backend branch `Update-Back-as-per-GDD`. Every field is added: an older game build ignores it.

## 1. Store front: `drop.featured` and `nextDrop.featured`

`GET` Store front (`drop`): new `featured` = `"car_of_week"` | `"redrop"` | `null`. `null` = a normal new-car drop, as before. `nextDrop` (the teaser) carries the same field.

- `"car_of_week"`: write **Car of the week**. Only in the GST month of the first drop (January 2027), with a Drop 01 car (Epic CAR-003, Common CAR-002, Rare CAR-004; if the 7 Jan Legendary CAR-005 is late, Legendary → CAR-003 as well, Store Design #9). The server checks only "Drop 01 car"; matching the rarity is the admin's job.
- `"redrop"`: write **RE-DROP · [name]** (name = `drop.name`). After the launch month, one car from any earlier drop; not voted, no rest needed.
- With `featured` set: `drop.car` is one earlier car, `drop.also` is empty, `drop.car` has **no `NEW` tag** (`tag: null`), the price is full (no deal that week), the car takes **no Debut pedestal**, and the week is a normal 7-day window shown in the Current Drop banner (`endsAt`).
- The car keeps its first release date: catalog cards never show NEW for it.
- The monthly Re-Drop (`redrop` object, 3rd Thursday, 3–5 items) is unchanged and is not the same thing as `drop.featured`.

## 2. NT-010 in such a week

The server sends NT-010 variant **C** ("{car_name} is Car of the week" / "See it in the Showroom tonight.") in a `car_of_week` week and variant **D** ("{car_name} is back" / "Tonight's Re-Drop is in the Showroom.") in a `redrop` week, button "See the Car". They replace variant A for everyone that week and are not A/B arms: EX-034 gives no variant. The Unity side has nothing to do (the push opens the Store as before).

## 3. EX-011

A `featured` week is not a new drop: the switchback never moves its go-live hour.
