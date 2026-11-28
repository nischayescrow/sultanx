# Trailer and preview videos

The "First look" section uses four files in `public/video/`, all made from the master
trailer (`_incoming/SultanX_Trailer_60s_1080p_v4.mp4`, 1920×1080, 30 fps, no audio, 57 MB).

| File | What | Size target |
|---|---|---|
| `trailer-1080.mp4` | Full 60 s trailer, pop-up player | 3 Mbps → ~22 MB |
| `trailer-720.mp4` | Same, for Data Saver / slow connections | 1.5 Mbps → ~11 MB |
| `trailer-loop-1080.mp4` | 16 s muted background loop (from 0:10) | 2.6 Mbps → ~5 MB |
| `trailer-loop-720.mp4` | Same loop for phones (≤ 767 px wide) | 1.3 Mbps → ~2.5 MB |

Stills: `src/assets/preview/trailer-loop-poster.jpg` (frame at 0:10, shown before the loop
plays) and `src/assets/preview/trailer-poster.jpg` (frame at 0:46, shown in the pop-up while
the trailer loads). Astro converts them to AVIF/WebP at build time.

**Hard limit:** Cloudflare Pages rejects any single file over 25 MiB. Keep the full
trailer at or below ~3 Mbps for 60 s. A longer or higher-bitrate trailer should go on
YouTube instead (set `trailer.src` to `"youtube:VIDEO_ID"` in `src/data/preview.ts`).

## Encoding (ffmpeg, two-pass H.264)

H.264 High plays on every browser and phone. Two passes hit the size target exactly;
`+faststart` lets playback begin before the file finishes downloading.

```sh
# $SRC = master trailer, $BR = bitrate in kbps, $H = height (1080 or 720)
# Loop files: add  -ss 10 -t 16  before -i
ffmpeg -y -i "$SRC" -an -vf "scale=-2:$H:flags=lanczos" -c:v libx264 -preset slower -tune film \
  -profile:v high -pix_fmt yuv420p -g 60 -keyint_min 30 -sc_threshold 40 \
  -b:v ${BR}k -maxrate $((BR*2))k -bufsize $((BR*2))k -pass 1 -f mp4 NUL      # /dev/null on mac/Linux
ffmpeg -y -i "$SRC" -an -vf "scale=-2:$H:flags=lanczos" -c:v libx264 -preset slower -tune film \
  -profile:v high -pix_fmt yuv420p -g 60 -keyint_min 30 -sc_threshold 40 \
  -b:v ${BR}k -maxrate $((BR*2))k -bufsize $((BR*2))k -pass 2 -movflags +faststart out.mp4

# Stills
ffmpeg -y -ss 10 -i "$SRC" -frames:v 1 -q:v 1 src/assets/preview/trailer-loop-poster.jpg
ffmpeg -y -ss 46 -i "$SRC" -frames:v 1 -q:v 1 src/assets/preview/trailer-poster.jpg
```

If a future trailer has sound, drop `-an` and add `-c:a aac -b:a 128k` (and allow for
the extra ~1 MB per minute).
