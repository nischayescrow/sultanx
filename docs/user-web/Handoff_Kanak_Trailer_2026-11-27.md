# Handoff: Kanak — Sultan X trailer (2026-11-27)

From: Nishchay · Approves: Ashish (concept, rough cut, final) · Detail: `docs/trailer-brief.md`

---

## 1. The job

Make the first **Sultan X: Royal Drift** trailer in Unity: an AAA-looking car-drift trailer, **30 seconds**, using our own cars, maps and game UI.

- **Reference:** Forza Horizon 6, PS5 Pre-Order Trailer → https://www.youtube.com/watch?v=R1i2iOB2608. Match its pace, camera work and polish, but with our game, culture and content.
- **Where it goes:**
  - the website's "First look" section, as a muted background loop plus a "Watch trailer" pop-up;
  - YouTube;
  - social media.

## 2. What makes the reference work

- **It's real game footage.** "Captured on PS5" stays on screen the whole time; it's not CGI.
- **Structure:**
  1. A world aerial.
  2. A one-line hook card.
  3. The platform announcement over a hero line-up of cars.
  4. About 14 seconds of fast cuts (1–1.5 s each) on the music beat.
  5. A car passes the camera and wipes to the logo end card.
  6. One small extra hook at the end.
- **Cameras:** low, tyre-level tracking shots; detail close-ups (gauges, rims, tail lights); one top-down crowd shot.
- **Light:** golden hour, then night neon on a wet road; light flares, motion blur, smoke and dust.
- **Words:** only 3–4 short, bold text cards. The music drives every cut.

## 3. Our concept: "Skill is the only crown"

One night on the Desert Road: drift duels, an Elimination, the Drift Club crowd, and the rank ladder climbing from Salik to the Sultan X crown. It ends on pre-registration.

| Time | Shot | Text card (Arabic / English) |
|---|---|---|
| 0:00–0:02 | Drone sweep over the night canyon road, headlights snaking below | — |
| 0:02–0:05 | Tyre-level shot: rear wheel throws sand as the car enters a drift | المهارة وحدها تصنع التاج / Skill is the only crown |
| 0:05–0:07 | Hero line-up on the gold circle of the lobby plaza at sunset, Falcon GT in front | قريبًا على Android وiOS / Coming to Android & iOS |
| 0:07–0:19 | Montage on the beat: HUD close-up (drift score, angle and speed counting up) · tandem Drift Duel with gold and steel trails · Crown number plate "A 0007" and rims with underglow · Elimination cut with the "ELIMINATED" flash · top-down Drift Club crowd on foot · rank badges climbing Salik → Sultan X · golden-hour guardrail slide · night tail lights and smoke over the camera | — |
| 0:19–0:25 | Car drifts at the camera, smoke fills the frame, our **Mashrabiya Doors** close and open on the logo | SULTAN X: ROYAL DRIFT · سجّل مسبقًا الآن / Pre-register now · Google Play / App Store "Coming soon" |
| 0:25–0:30 | Garage turntable with a light sweep over the car | بالجدارة، لا بالشراء / Built, not bought. |

Footer on every shot: **"In-game footage. Work in progress."** / لقطات من داخل اللعبة. قيد التطوير.

You can change shots if you find better ones in the game; keep the structure and the rules in section 6.

## 4. How to make it in Unity

1. **Scene:** work in the Unity Editor on a PC with the real game scenes: Desert Road, lobby plaza, garage. Use PC-level quality settings, not the phone build.
2. **Driving:**
   - Drive real drift runs, or play back a perfect run with our replay system (it already has a **Cinematic** camera mode; see screen SOC-08b) and film it from many angles.
   - Use Timeline animation for tandem drifts and the line-up.
3. **Cameras (Cinemachine):**
   - **Dolly track:** low tracking shots.
   - **Follow cam:** behind the rear wheel.
   - **Drone path:** the opening aerial.
   - **Orbit:** the garage turntable.
   - **Feel:** light handheld noise, plus Impulse shake on kerbs.
4. **AAA look (URP post-processing):**
   - **Lens:** motion blur, depth of field on close-ups, film grain.
   - **Light:** bloom and lens flares on headlights.
   - **Colour:** night blue with gold highlights, to match the website.
   - **Reflections:** a wet-road look at night (reflection probes or planar reflection).
   - **Particles:** turn up tyre smoke, sand spray and drift trails for the camera.
5. **Capture (Unity Recorder):** 3840×2160 at 60 fps (ProRes or an image sequence for the edit). The HUD is **off** for cinematic shots and **on** for one or two gameplay shots.
6. **Edit:** DaVinci Resolve or Premiere. Cut on the music, add the text cards (Rajdhani for English, Cairo for Arabic, gold on dark), mix music with real game SFX (engine, tyre squeal), and export Arabic and English versions.

## 5. Deliverables (send to Nishchay)

| File | Spec | Used for |
|---|---|---|
| `sultanx-trailer-30s-ar.mp4` and `…-en.mp4` | 1920×1080, 60 fps, H.264, with sound (also keep a 4K master) | YouTube; website "Watch trailer" |
| `preview-loop.mp4` and `preview-loop.webm` | 10–15 s from the montage, **muted**, seamless loop, 1920×1080, under ~4 MB, no text cards | Website "First look" background |
| `preview-poster.jpg` | 1920×1080 still | Shown before the loop loads |
| `sultanx-trailer-15s-vertical.mp4` | 9:16, 1080×1920 | TikTok, Reels, Shorts |

**Checkpoints, each reviewed by Ashish:**
1. A storyboard or rough animatic.
2. A rough cut with temp music.
3. The final cut in both languages.

## 6. Rules (must follow)

- **No dates, prices, revenue or player numbers** anywhere. End on "Pre-register now" and "Coming soon".
- **Only show what is in the GDD.**
  - **Launch modes:** Training, Drift Duel, Elimination and Drift Club.
  - **Later modes:** Royal Chase and Dune Hill Climb only appear with a "Coming later" label.
- **A player is a "Captain"**, never a "driver". Ranks are Salik · Saqr · Fursan · Ameer · Malik · Sultan X.
- **Launch car:** the GDD launches with one car body, **Desert Stallion**. Show it too; the Falcon GT can be the hero if Ashish agrees.
- **Car rights:** City Ghost looks like a Dodge Charger and Falcon GT like a Ford Mustang. Check with Smit that the cars are cleared before anything goes public.
- **Bots:** never suggest "every opponent is a real player"; the game never announces bots.
- **Footage line:** keep "In-game footage. Work in progress." on screen.
- **No age-rating badge:** no store rating has been chosen yet.
- **Arabic:** all Arabic text gets a native-speaker check before release.
- **Music:** use the game's own music, or a track licensed for web, YouTube and social.

## 7. Assets and where to find them

- **Game facts:** the GDD at `G:\Shared drives\Bilkesh\Sultan X\GDD` (start at `Sultan X GDD Master Index.xlsx`).
- **Logo and rank badges (PNG):**
  - **Where:** the `sultanx-website` repo, `src/assets/brand/logo.png` and `src/assets/ranks/`.
  - **Better versions:** ask Smit for vector or high-res copies.
- **Mashrabiya Doors transition (timing and look):** the "Royal Mashrabiya Doors" and "Sultan X · All UI Animations" canvases (ask Nishchay for the links). Timing: close 0.28 s, seal 0.12 s, open 0.30 s.
- **Music and SFX:** the "Sultan X · All Sounds, Music and Developer Handoff" canvas (ask Nishchay).
- **Colours:** night blue grounds `#07090B` / `#101216`; gold `#F0BE5A` / `#FCD85C`.
- **Full shot ideas and specs:** `docs/trailer-brief.md` in the `sultanx-website` repo.

## 8. Open questions (ask Ashish)

- Is the Falcon GT the hero car, or the Desert Stallion as the launch car?
- Music: the game soundtrack, or a licensed track?
- Arabic voice-over, or text cards only?
