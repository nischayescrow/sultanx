// Game preview section (Rockstar-style "first look").
// Swap footage by replacing files in public/video/. No code change needed for the loop.
//
// loop:    short muted clip that plays behind the section (10–20 s, 1920×1080, keep it under ~4 MB).
//          PLACEHOLDER: the game's splash intro from the Core & Lobby canvas, until Maulik sends gameplay.
// trailer: full trailer with sound, shown in a pop-up player. Use a file path ("/video/trailer.mp4")
//          or a YouTube video id ("youtube:XXXXXXXXXXX"). null shows "Trailer coming soon".
export const PREVIEW = {
  loop: "/video/preview-loop.mp4",
  trailer: null as string | null,
};
