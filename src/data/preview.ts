// Game preview section (Rockstar-style "first look").
//
// media:   "stage" shows the featured car (src/assets/cars/03-falcon-gt.webp) on the game's
//          lobby plaza (src/assets/hero/lobby-plaza.jpg). Swap either file to change it.
//          "video" plays `loop` instead: a short muted clip behind the section
//          (10–20 s, 1920×1080, under ~4 MB). Switch to "video" when Maulik's gameplay clip arrives.
// loop:    file in public/video/. Now the game's splash intro from the Core & Lobby canvas.
// trailer: full trailer with sound, shown in a pop-up player. Use a file path ("/video/trailer.mp4")
//          or a YouTube video id ("youtube:XXXXXXXXXXX"). null shows "Trailer coming soon".
export const PREVIEW = {
  media: "stage" as "stage" | "video",
  loop: "/video/preview-loop.mp4",
  trailer: null as string | null,
};
