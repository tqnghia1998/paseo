// The Space App Vibing palette: exactly 13 colours per mode, and nothing else. Every surface of an embedded frame
// (the default tints, the Chief frame, the theme plugin) is derived from these by the SAME role mapping in light and
// dark; a mode only changes the values, never which colour plays which role. Values equal Space App Vibing's
// `--palette-*` primitives (docs/theme.md); `plugins/space-app-vibing-theme/index.client.ts` restates them because a
// plugin cannot import app source (`palette.test.ts` keeps both in step), and `docs/theme-sites.md` lists every place
// a primitive is a literal hex.
export interface VibingPrimitives {
  /** neutral-850: the canvas (every panel, chat, list, inputs placed on the canvas). */
  canvas: string;
  /** neutral-800: the raised card (cards, boxes, menus, popovers). */
  raised: string;
  /** neutral-750: hovered rows and the embedded frames' secondary fills. */
  hover: string;
  /** neutral-700: the selected tone and strong borders. */
  selected: string;
  /** neutral-400: faint text (hints, placeholders, disabled). */
  faint: string;
  /** neutral-300: subdued text. */
  subdued: string;
  /** neutral-200: the default text. */
  text: string;
  /** The border (hairlines and outlines). */
  border: string;
  blue: string;
  green: string;
  yellow: string;
  red: string;
  purple: string;
}

export const VIBING_PALETTES = {
  dark: {
    canvas: "#1d2125",
    raised: "#24292e",
    hover: "#292f35",
    selected: "#444d56",
    faint: "#959da5",
    subdued: "#d1d5da",
    text: "#f6f8fa",
    border: "#2b3137",
    blue: "#79b8ff",
    green: "#28a745",
    yellow: "#f9c513",
    red: "#f97583",
    purple: "#b392f0",
  },
  light: {
    canvas: "#ffffff",
    raised: "#f8f8fa",
    hover: "#f4f4f7",
    selected: "#ebebef",
    faint: "#58595b",
    subdued: "#414246",
    text: "#1a1d1e",
    border: "#dddde2",
    blue: "#1260a2",
    green: "#0d6d18",
    yellow: "#7c570e",
    red: "#b91a22",
    purple: "#4e41d8",
  },
} as const satisfies Record<"dark" | "light", VibingPrimitives>;

/**
 * The colours of the `space-app-vibing-theme` plugin, from a palette. One mapping for both modes: this is the
 * only place that decides which primitive plays which Paseo role.
 */
export function pluginThemeColors(p: VibingPrimitives) {
  return {
    background: p.canvas,
    foreground: p.text,
    raised: p.hover,
    control: p.raised,
    border: p.border,
    raisedStrong: p.hover,
    sidebar: p.canvas,
    sidebarHover: p.hover,
    sidebarSelected: p.raised,
    surface4: p.faint,
    foregroundExtraMuted: p.faint,
    popover: p.raised,
    selected: p.selected,
    accent: p.blue,
    mutedForeground: p.subdued,
    ring: p.faint,
  };
}

/** The role a hex plays in a mode's palette (`canvas`, `hover`, ...), or undefined for any other value. */
export function paletteRole(
  mode: "dark" | "light",
  hex: string,
): keyof VibingPrimitives | undefined {
  const palette: VibingPrimitives = VIBING_PALETTES[mode];
  return (Object.keys(palette) as (keyof VibingPrimitives)[]).find((role) => palette[role] === hex);
}
