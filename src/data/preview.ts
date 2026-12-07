// Game preview section (Rockstar-style "first look").
//
// media:   "video" plays `loop`: a short muted clip behind the section. It only loads once
//          the section scrolls into view; phones and data-saver visitors get the `small` file.
//          "stage" shows the featured car (src/assets/cars/03-falcon-gt.webp) on the game's
//          lobby plaza (src/assets/hero/lobby-plaza.jpg) instead.
// loop:    files in public/video/. Now a 16 s cut from the middle of the 60 s trailer
//          (no letterbox, no logo). Keep each under ~6 MB. The still shown before it plays
//          is src/assets/preview/trailer-loop-poster.jpg (the clip's first frame).
// trailer: full trailer shown in the pop-up player. `src` is a file in public/video/
//          or a YouTube video id written as "youtube:XXXXXXXXXXX"; `small` is a lighter file
//          for slow connections. Its still is src/assets/preview/trailer-poster.jpg.
//          null shows "Trailer coming soon".
//
// Cloudflare Pages rejects files over 25 MiB, so every video here must stay under that.
// Encoding settings used: docs/video.md
export const PREVIEW = {
  // false hides the "Watch trailer" button and its pop-up (the loop still plays).
  showTrailerButton: false,
  media: "video" as "stage" | "video",
  loop: { src: "/video/trailer-loop-1080.mp4", small: "/video/trailer-loop-720.mp4" },
  trailer: { src: "/video/trailer-1080.mp4", small: "/video/trailer-720.mp4" } as {
    src: string;
    small?: string;
  } | null,
};
