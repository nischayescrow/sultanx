# Sultan X: Royal Drift — first trailer brief

Date: 2026-11-27 · For: Unity team (cinematics) and Ashish · Reference: Forza Horizon 6, PS5 Pre-Order Trailer (30 s), https://www.youtube.com/watch?v=R1i2iOB2608

**Short answer: yes, a Unity developer can make this with our own cars.** Forza's trailer is in-engine footage ("Captured on PS5" is on screen the whole time) shot with cinematic cameras and cut to music. Unity has the same tools built in: Cinemachine for cameras, Timeline for sequencing, Unity Recorder for capture, and URP post-processing for the look. The GDD already plans this: the team sprint sheet has **Cinematics → Trailers** (status To do, Alpha phase, sprint 6), but no one is assigned to the Cinematics role yet.

---

## 1. What the reference does (30 s)

| Time | Shot | Text on screen | Why it works |
|---|---|---|---|
| 0–1 s | Aerial of the world (Japan, Mt Fuji, countryside) | — | Sets the place at once |
| 1–4 s | Car through a road with snow walls | Press quote: "One of the greatest racing games of this generation" | Credibility hook |
| 4–6 s | Hero line-up of cars parked under a highway | "Coming to PlayStation 5" | The news, said plainly |
| 6–20 s | Fast montage, about 1–1.5 s per cut on the music: cockpit gauges, tyre-level drift through cherry blossoms with gravel spray, top-down car meet on a neon street, night city chase on a wet road, tail-light close-up, low shot behind a guardrail at sunset, convoy into the sun | none | Speed, variety, detail. Every shot shows a different time of day, place or angle |
| 20–24 s | A car passes the camera and wipes to the logo end card with fireworks | Logo, date, "Pre-order the Premium Edition", platform | One clear call to action |
| 24–30 s | Sunset over the sea | "Play the new expansion on day one" | A second, smaller hook after the logo |

Patterns worth copying:
- **Cameras:** low, tyre-level tracking shots; small detail close-ups (gauges, rims, lights); one top-down "crowd" shot.
- **Light:** golden hour, then night neon on a wet road; light flares and motion blur.
- **Words:** very little text, only 3–4 short cards in big bold type. The music drives every cut.
- **Honesty:** a small "Captured on PS5" line on every shot tells viewers it's real game footage.

---

## 2. Our version: concept

**Recommended: "Skill is the only crown" (Salik → Sultan X).** One night on the Desert Road: drift duels, an Elimination, the Drift Club crowd, and a rank ladder climbing to the Sultan X crown. It sells what is special about us (skill-only ranked drift, Gulf culture, Arabic-first) and ends on pre-registration.

Two other ideas for later trailers:
- **"Built, not bought."** The same car, stock and with a full kit: the stock one wins on skill. It sells the no pay-to-win promise.
- **"The Majlis."** Drift Club at night: Captains on foot, ride-alongs, Car Grab, plates, Crews. It sells the social side, and suits a Ramadan season teaser.

---

## 3. Shot list: 30 s "Skill is the only crown"

All shots come from our own game on the launch map (Desert Road), the lobby plaza and the garage. Text cards are in Arabic first, with an English version of the cut.

| Time | Shot (Unity) | Text card (AR / EN) |
|---|---|---|
| 0:00–0:02 | Drone sweep over the night canyon road, headlights snaking below | — |
| 0:02–0:05 | Tyre-level tracking shot: rear wheel throwing sand as the car enters a drift | المهارة وحدها تصنع التاج / **Skill is the only crown** |
| 0:05–0:07 | Hero line-up on the gold circle of the lobby plaza at sunset (Falcon GT front and centre) | قريبًا على Android وiOS / **Coming to Android & iOS** |
| 0:07–0:08 | Cockpit or HUD close-up: drift score, angle and speed counting up (real game HUD) | — |
| 0:08–0:09 | Drift Duel: two cars in a tandem drift, gold and steel drift trails | — |
| 0:09–0:10 | Close-up: Crown number plate (for example "A 0007"), then rims with underglow | — |
| 0:10–0:12 | Elimination: five cars, the lowest is cut, "ELIMINATED" flashes (game UI) | — |
| 0:12–0:13 | Top-down shot of the Drift Club: Captains on foot around parked cars, lanterns | — |
| 0:13–0:15 | Rank badges climb fast: Salik → Saqr → Fursan → Ameer → Malik → **Sultan X** (game art) | — |
| 0:15–0:17 | Low guardrail shot at golden hour, car sliding past with a long drift trail | — |
| 0:17–0:19 | Night: tail lights and exhaust FX close-up, smoke rolling over the camera | — |
| 0:19–0:20 | Car drifts toward the camera; smoke fills the frame | — |
| 0:20–0:25 | **Mashrabiya Doors** close over the smoke (our game's own transition), seal lights up, doors open on the logo | **SULTAN X: ROYAL DRIFT** · سجّل مسبقًا الآن / **Pre-register now** · Google Play / App Store "Coming soon" |
| 0:25–0:30 | Garage turntable, light sweep over the new car | بالجدارة، لا بالشراء / **Built, not bought.** |

On-screen footer for the whole trailer: **"In-game footage. Work in progress."** (Arabic: لقطات من داخل اللعبة. قيد التطوير.)

Music: a drift track cut to the beat, for example Arabic percussion with modern trap or phonk (phonk is the sound of drift culture). Use the game's own music and SFX from the audio set (engine, tyre squeal, horn), or a licensed track with web and social rights.

---

## 4. How to shoot it in Unity

1. **Cars and map:** use the real game scene (Desert Road, lobby plaza, garage) in the Unity Editor on a PC, not a phone build, so quality can be turned up.
2. **Driving:**
   - **Real drifts:** a good player drives real drift runs. Our replay system already records matches and has a **Cinematic** camera mode (Replay screen SOC-08b), so record one perfect drift and film it again and again from different cameras.
   - **Choreographed shots:** for tandem drifts and the line-up, move the cars along a Timeline animation track.
3. **Cameras (Cinemachine):**
   - **Dolly track:** for the tyre-level tracking shots and the guardrail pass.
   - **Follow cam:** low and close behind the rear wheel.
   - **Orbit:** for the garage turntable.
   - **Drone path:** for the opening aerial.
   - **Feel:** add slight handheld noise, plus Impulse shake when the car hits a kerb.
4. **Look (URP post-processing, film settings):**
   - **Lens:** motion blur, depth of field on close-ups, film grain.
   - **Light:** bloom on headlights, lens flares.
   - **Colour:** night blue with gold highlights, to match the website.
   - **Reflections:** a wet-road look for the night shots (reflection probes or planar reflection).
   - **Particles:** turn up tyre smoke, sand spray and drift-trail effects for camera.
5. **Capture (Unity Recorder):**
   - Record at 3840×2160, 60 fps (H.264, or ProRes or an image sequence for editing), then export at 1920×1080. Recording offline means frame rate never drops.
   - Turn the game HUD **off** for cinematic shots and **on** for one or two gameplay shots, to show it's a real game.
6. **Edit:** cut in DaVinci Resolve or Premiere, add the text cards (Rajdhani for English, Cairo for Arabic, gold on dark), mix music and SFX, then make the Arabic and English versions.

Rough effort for one Unity developer who knows Cinemachine, plus one editor: about a week. That's 1–2 days to set up cameras and the look, 2–3 days to shoot, and 1–2 days to edit, add titles and mix.

---

## 5. Deliverables (one shoot, several cuts)

| Cut | Spec | Where it goes |
|---|---|---|
| **Trailer** (with sound) | 30 s, 1920×1080 (plus a 4K master), MP4 H.264, AR and EN | YouTube; the website's "Watch trailer" button |
| **Website loop** (muted) | 10–15 s from the montage, seamless loop, 1920×1080, MP4 H.264 under ~4 MB (plus WebM) | Website "First look" section background |
| **Poster frame** | 1920×1080 still from the trailer | Website (shown before the loop loads) |
| **Store preview** | 15–30 s, captured **on a real phone** (App Store app previews must be in-app footage) | App Store and Google Play listings |
| **Vertical cut** | 9:16, 15 s | TikTok, Instagram Reels, YouTube Shorts |
| **Bumper** | 6 s | Ads |

---

## 6. Rules for every cut (from the brief and the GDD)

- **No dates, prices, revenue or targets.** End on "Pre-register now" and "Coming soon", not on a date like the Forza end card.
- **Only show what is in the GDD.** Modes at launch are Training, Drift Duel, Elimination and Drift Club. If Royal Chase or Dune Hill Climb appear, label them "Coming later".
- **The launch car:** the GDD launches with one car body, Desert Stallion (4 themes); other bodies (Falcon GT, City Ghost and more) arrive after launch. Show the Falcon GT as the hero if Ashish agrees, but include the Desert Stallion too.
- **Car rights:** some current car bodies look like real models (City Ghost looks like a Dodge Charger, Falcon GT like a Ford Mustang). Smit should clear the cars before any public trailer.
- **Footage line:** keep "In-game footage. Work in progress." on screen.
- **Bots:** don't claim "every opponent is a real player". The GDD never announces bots.
- **No age-rating badge yet:** no store rating has been chosen.
- **Arabic:** the native Arabic reviewer checks all Arabic text cards.

---

## 7. Hooking it into the website (ready now)

When the files arrive:
1. Put the loop in `public/video/preview-loop.mp4` and set `media: "video"` in `src/data/preview.ts`.
2. Upload the trailer to YouTube and set `trailer: "youtube:VIDEO_ID"` in the same file. The "Watch trailer" button then opens it in a pop-up player.

Both are one-line changes; the player, pause button and lazy loading are already built.
