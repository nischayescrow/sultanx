import { alpha, createTheme } from "@mui/material/styles";
import type {} from "@mui/x-data-grid/themeAugmentation";

/**
 * UX2 (Maulik §102 #1): the admin in the boards' dark / gold design.
 * Colours, radii, shadows and type mirror Admin canvas 8 (`project/adm.css`,
 * `ds/sultanx/tokens.json`, Royal theme). The same values are CSS variables in
 * `index.css` (`:root`), so Tailwind classes and MUI read one palette.
 * Sizes stay on the admin's own web scale (the boards draw at 1920 px with a
 * 25 px floor); layouts and behaviour are unchanged.
 */
export const SX = {
  bgVoid: "#07090b",
  bgNight: "#101216",
  surfaceHi: "#2e2e32",
  surfaceLo: "#161619",
  surfaceGlass: "rgba(255,255,255,0.05)",
  lineSoft: "rgba(255,255,255,0.14)",
  accent: "#f0be5a",
  accentHi: "#fcd85c",
  accentMid: "#deaa46",
  accentDeep: "#d0961c",
  onAccent: "#1a1204",
  line: "rgba(240,190,90,0.32)",
  lineStrong: "rgba(240,190,90,0.8)",
  accentWash: "rgba(240,190,90,0.14)",
  text: "#ffffff",
  textMuted: "#c8d0d8",
  textDim: "#a8b0b8",
  steelLo: "#78828e",
  ok: "#5ed096",
  bad: "#ff7868",
  badSoft: "#fa968c",
  info: "#78dcec",
  epic: "#b06cec",
  legendary: "#f58c28",
  font: "'Rajdhani','Cairo',sans-serif",
  panel: "linear-gradient(180deg,rgba(46,46,50,.92),rgba(22,22,25,.92))",
  cta: "linear-gradient(180deg,#fcd85c,#d0961c)",
  shadowPanel: "0 12px 40px rgba(0,0,0,.5)",
  shadowCta: "0 6px 18px rgba(0,0,0,.5)",
} as const;

/** Uppercase label style (adm.css `.lbl` / `.fld>span` / `.tbl th`). */
const caps = {
  fontWeight: 700,
  letterSpacing: "0.08em",
  textTransform: "uppercase" as const,
};

const theme = createTheme({
  palette: {
    mode: "dark",
    primary: {
      main: SX.accent,
      light: SX.accentHi,
      dark: SX.accentDeep,
      contrastText: SX.onAccent,
    },
    secondary: { main: SX.textMuted, contrastText: SX.bgVoid },
    error: { main: SX.bad, light: SX.badSoft, contrastText: "#1a0604" },
    warning: { main: SX.accentHi, light: SX.accentHi, contrastText: SX.onAccent },
    info: { main: SX.info, contrastText: SX.bgVoid },
    success: { main: SX.ok, contrastText: SX.bgVoid },
    background: { default: SX.bgNight, paper: SX.surfaceLo },
    text: { primary: SX.text, secondary: SX.textMuted, disabled: SX.steelLo },
    divider: SX.lineSoft,
    action: {
      hover: "rgba(255,255,255,0.06)",
      selected: SX.accentWash,
      disabledBackground: "rgba(255,255,255,0.08)",
      disabled: SX.steelLo,
    },
  },
  shape: { borderRadius: 6 },
  typography: {
    fontFamily: SX.font,
    fontWeightRegular: 500,
    fontWeightMedium: 600,
    fontWeightBold: 700,
    h1: { fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" },
    h2: { fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" },
    h3: { fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase" },
    h4: { fontWeight: 700, letterSpacing: "0.06em" },
    h5: { fontWeight: 700, letterSpacing: "0.06em" },
    h6: { fontWeight: 700, letterSpacing: "0.04em" },
    body2: { fontSize: "0.9375rem" },
    caption: { fontSize: "0.875rem" },
    subtitle2: { ...caps, color: SX.accent },
    overline: { ...caps, letterSpacing: "0.14em", color: SX.accent },
    button: { ...caps },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: { body: { background: SX.bgNight } },
    },
    MuiPaper: {
      defaultProps: { elevation: 0 },
      styleOverrides: {
        root: {
          backgroundImage: SX.panel,
          backgroundColor: SX.surfaceLo,
          border: `1px solid ${SX.line}`,
          color: SX.text,
        },
        // A panel inside a panel: adm.css `.pnl.flat`.
        outlined: {
          backgroundImage: "none",
          backgroundColor: SX.surfaceGlass,
          borderColor: SX.lineSoft,
        },
      },
    },
    MuiCard: {
      defaultProps: { elevation: 0 },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: { borderRadius: 6, whiteSpace: "nowrap", fontSize: "0.9375rem" },
        sizeSmall: { fontSize: "0.875rem" },
        contained: {
          color: SX.onAccent,
          backgroundImage: SX.cta,
          boxShadow: SX.shadowCta,
          "&:hover": { backgroundImage: SX.cta, filter: "brightness(1.08)", boxShadow: SX.shadowCta },
          "&.Mui-disabled": { backgroundImage: "none", boxShadow: "none" },
        },
        containedError: {
          backgroundImage: "none",
          backgroundColor: SX.bad,
          color: "#1a0604",
          "&:hover": { backgroundImage: "none", backgroundColor: SX.badSoft },
        },
        containedSuccess: {
          backgroundImage: "none",
          "&:hover": { backgroundImage: "none" },
        },
        containedInfo: {
          backgroundImage: "none",
          "&:hover": { backgroundImage: "none" },
        },
        outlined: {
          color: SX.text,
          borderColor: SX.lineStrong,
          backgroundColor: SX.surfaceGlass,
          "&:hover": { borderColor: SX.accentHi, backgroundColor: SX.accentWash },
        },
        outlinedError: {
          color: SX.bad,
          borderColor: SX.bad,
          backgroundColor: "rgba(255,120,104,.08)",
          "&:hover": { borderColor: SX.badSoft, backgroundColor: "rgba(255,120,104,.14)" },
        },
        text: { color: SX.accent },
      },
    },
    MuiIconButton: {
      styleOverrides: { root: { color: SX.textMuted } },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          backgroundColor: SX.surfaceLo,
          borderRadius: 4,
          fontWeight: 600,
          "& .MuiOutlinedInput-notchedOutline": { borderColor: SX.lineSoft },
          "&:hover:not(.Mui-disabled):not(.Mui-error) .MuiOutlinedInput-notchedOutline": {
            borderColor: SX.line,
          },
          "&.Mui-focused .MuiOutlinedInput-notchedOutline": { borderColor: SX.lineStrong, borderWidth: 1 },
          "&.Mui-error .MuiOutlinedInput-notchedOutline": { borderColor: SX.bad },
          "&.Mui-disabled": { backgroundColor: "rgba(22,22,25,.6)" },
        },
      },
    },
    MuiInputLabel: {
      styleOverrides: {
        root: { color: SX.textMuted, fontWeight: 600, "&.Mui-focused": { color: SX.accent } },
        // Filled inputs: the raised label gets the input colour so it reads as a notch, not text over the field.
        outlined: {
          "&.MuiInputLabel-shrink": { backgroundColor: SX.surfaceLo, padding: "0 6px", marginLeft: -6, borderRadius: 3 },
        },
      },
    },
    MuiFormLabel: {
      styleOverrides: { root: { color: SX.textMuted, fontWeight: 600, "&.Mui-focused": { color: SX.accent } } },
    },
    MuiFormHelperText: {
      styleOverrides: { root: { color: SX.textDim } },
    },
    MuiSelect: {
      styleOverrides: { icon: { color: SX.accent } },
    },
    MuiMenu: {
      styleOverrides: {
        paper: { backgroundImage: "none", backgroundColor: SX.surfaceLo, border: `1px solid ${SX.line}` },
      },
    },
    MuiMenuItem: {
      styleOverrides: {
        root: {
          fontWeight: 600,
          "&.Mui-selected": { backgroundColor: SX.accentWash, color: SX.accentHi },
          "&.Mui-selected:hover": { backgroundColor: alpha(SX.accent, 0.2) },
        },
      },
    },
    MuiAutocomplete: {
      styleOverrides: {
        paper: { backgroundImage: "none", backgroundColor: SX.surfaceLo, border: `1px solid ${SX.line}` },
      },
    },
    MuiPopover: {
      styleOverrides: { paper: { backgroundImage: "none", backgroundColor: SX.surfaceLo } },
    },
    MuiDialog: {
      styleOverrides: {
        paper: {
          backgroundImage: SX.panel,
          backgroundColor: SX.surfaceLo,
          border: `1px solid ${SX.lineStrong}`,
          boxShadow: SX.shadowPanel,
          borderRadius: 8,
        },
      },
    },
    MuiDialogTitle: {
      styleOverrides: { root: { fontWeight: 700, letterSpacing: "0.06em" } },
    },
    MuiBackdrop: {
      styleOverrides: { root: { "&:not(.MuiBackdrop-invisible)": { backgroundColor: "rgba(7,9,11,.72)" } } },
    },
    MuiTooltip: {
      styleOverrides: {
        tooltip: {
          backgroundColor: SX.bgVoid,
          border: `1px solid ${SX.line}`,
          color: SX.text,
          fontSize: "0.85rem",
          fontWeight: 600,
        },
        arrow: { color: SX.bgVoid },
      },
    },
    MuiTableContainer: {
      styleOverrides: {
        root: {
          border: `1px solid ${SX.lineSoft}`,
          borderRadius: 6,
          backgroundColor: "rgba(7,9,11,.35)",
          backgroundImage: "none",
        },
      },
    },
    MuiTableCell: {
      styleOverrides: {
        root: { borderBottom: `1px solid ${SX.lineSoft}`, color: SX.text },
        head: {
          ...caps,
          letterSpacing: "0.1em",
          color: SX.textDim,
          backgroundColor: "rgba(255,255,255,.03)",
        },
      },
    },
    MuiTableRow: {
      styleOverrides: {
        root: {
          "&.Mui-selected, &.Mui-selected:hover": { backgroundColor: SX.accentWash },
          "&:last-child td": { borderBottom: "none" },
        },
      },
    },
    MuiDataGrid: {
      styleOverrides: {
        root: {
          border: `1px solid ${SX.lineSoft}`,
          borderRadius: 6,
          backgroundColor: "rgba(7,9,11,.35)",
          color: SX.text,
          "--DataGrid-containerBackground": "rgba(255,255,255,.03)",
          "--DataGrid-rowBorderColor": SX.lineSoft,
          "--DataGrid-t-color-border-base": SX.lineSoft,
          "--DataGrid-t-header-background-base": "#1b1b1f",
          "--DataGrid-t-color-background-base": "transparent",
        },
        columnHeaders: { borderBottom: `1px solid ${SX.lineSoft}` },
        columnHeaderTitle: { ...caps, letterSpacing: "0.1em", color: SX.textDim },
        cell: { borderColor: SX.lineSoft },
        row: {
          "&:hover": { backgroundColor: "rgba(255,255,255,.04)" },
          "&.Mui-selected": { backgroundColor: SX.accentWash },
        },
        footerContainer: { borderTop: `1px solid ${SX.lineSoft}` },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: { borderRadius: 3, fontWeight: 700, letterSpacing: "0.04em" },
        outlined: { backgroundColor: SX.bgVoid },
        filled: { backgroundColor: "rgba(255,255,255,.08)" },
      },
      // Board .bdg: tone text + tone border on bg-void; only primary is the filled gold .bdg.fill.
      variants: [
        {
          props: { variant: "filled" as const, color: "primary" as const },
          style: { backgroundColor: SX.accent, color: SX.onAccent },
        },
        ...(
          [
            ["error", SX.bad],
            ["success", SX.ok],
            ["warning", SX.accent],
            ["info", SX.info],
          ] as const
        ).map(([color, tone]) => ({
          props: { variant: "filled" as const, color },
          style: { backgroundColor: SX.bgVoid, color: tone, border: "1px solid currentColor" },
        })),
      ],
    },
    MuiAlert: {
      styleOverrides: {
        root: {
          borderRadius: 6,
          border: `1px solid ${SX.lineSoft}`,
          backgroundColor: SX.surfaceGlass,
          backgroundImage: "none",
          color: SX.textMuted,
        },
        standardInfo: { borderColor: "rgba(120,220,236,.5)", "& .MuiAlert-icon": { color: SX.info } },
        standardSuccess: { borderColor: "rgba(94,208,150,.5)", "& .MuiAlert-icon": { color: SX.ok } },
        standardWarning: { borderColor: SX.line, "& .MuiAlert-icon": { color: SX.accent } },
        standardError: { borderColor: "rgba(255,120,104,.6)", "& .MuiAlert-icon": { color: SX.bad } },
        outlined: { backgroundColor: SX.surfaceGlass },
        filled: { backgroundImage: "none" },
      },
    },
    MuiTabs: {
      styleOverrides: { indicator: { backgroundColor: SX.accent, height: 3 } },
    },
    MuiTab: {
      styleOverrides: {
        root: { ...caps, letterSpacing: "0.1em", color: SX.textMuted, "&.Mui-selected": { color: SX.accentHi } },
      },
    },
    MuiToggleButton: {
      styleOverrides: {
        root: {
          ...caps,
          color: SX.textMuted,
          borderColor: SX.line,
          backgroundColor: SX.surfaceGlass,
          "&.Mui-selected, &.Mui-selected:hover": { backgroundColor: SX.accentWash, color: SX.accentHi },
        },
      },
    },
    MuiSwitch: {
      styleOverrides: {
        switchBase: {
          color: SX.steelLo,
          "&.Mui-checked": { color: SX.onAccent },
          "&.Mui-checked + .MuiSwitch-track": { backgroundImage: SX.cta, opacity: 1 },
        },
        track: { backgroundColor: SX.surfaceLo, border: `1px solid ${SX.lineSoft}`, opacity: 1 },
      },
    },
    MuiCheckbox: {
      styleOverrides: { root: { color: SX.textDim, "&.Mui-checked": { color: SX.accent } } },
    },
    MuiRadio: {
      styleOverrides: { root: { color: SX.textDim, "&.Mui-checked": { color: SX.accent } } },
    },
    MuiLinearProgress: {
      styleOverrides: {
        root: { backgroundColor: SX.bgVoid, borderRadius: 8 },
        bar: { backgroundImage: `linear-gradient(90deg,${SX.accentDeep},${SX.accentHi})` },
      },
    },
    MuiDivider: {
      styleOverrides: { root: { borderColor: SX.lineSoft } },
    },
    MuiAccordion: {
      styleOverrides: { root: { "&::before": { display: "none" } } },
    },
    MuiAvatar: {
      styleOverrides: {
        root: {
          backgroundColor: SX.accentWash,
          border: `1px solid ${SX.lineStrong}`,
          color: SX.accentHi,
          fontWeight: 700,
        },
      },
    },
    MuiLink: {
      styleOverrides: { root: { color: SX.accent, fontWeight: 700, textUnderlineOffset: 4 } },
    },
  },
});

export default theme;
