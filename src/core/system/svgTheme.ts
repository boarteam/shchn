// The design system as a picture drawn without Figma needs it (svg.ts): the colour
// tokens of the library's Color collection in its Light mode, under the names the
// library and the CSS mirror (`--shchn-*`) give them, and the text styles of the
// components a system picture is made of. Read from the library on 2026-12-11; when
// the library changes a value, it changes here.

export const COLOR = {
  "surface/canvas": "#f8fafc",
  "text/primary": "#0f172a",
  "text/secondary": "#475569",
  "border/default": "#e2e8f0",
  "edge/default": "#64748b",
  "edge/strong": "#0f172a",
  "infra/zone/border": "#94a3b8",
  "infra/zone/fg": "#475569",
  "infra/host/bg": "#f1f5f9",
  "infra/host/border": "#cbd5e1",
  "infra/card/bg": "#ffffff",
  "infra/card/border": "#cbd5e1",
  "infra/external/bg": "#e2e8f0",
  "infra/external/border": "#94a3b8",
  "infra/chip/bg": "#f1f5f9",
  "infra/fg": "#334155",
  "env/production/bg": "#f97316",
  "env/production/fg": "#ffffff",
  "env/development/bg": "#334155",
  "env/development/fg": "#ffffff",
  "env/preview/bg": "#7c3aed",
  "env/preview/fg": "#ffffff",
  "env/staging/bg": "#0d9488",
  "env/staging/fg": "#ffffff",
  "env/outline": "#64748b",
  "state/not-yet/bg": "#fffbeb",
  "state/not-yet/border": "#f59e0b",
  "state/real/bg": "#eff6ff",
  "state/real/border": "#93c5fd",
  "plan/done": "#64748b",
  "plan/in-review": "#3b82f6",
  "plan/in-progress/bg": "#eff6ff",
  "plan/in-progress/border": "#3b82f6",
  "plan/not-started/bg": "#f1f5f9",
  "plan/not-started/border": "#cbd5e1",
  "plan/current/border": "#0f172a",
  // Since 2026-12-22: what a check or a transform does to a request, where a request ends, and a sender that means harm
  "action/stop/bg": "#fee2e2",
  "action/stop/fg": "#b91c1c",
  "action/redirect/bg": "#eff6ff",
  "action/redirect/fg": "#1d4ed8",
  "outcome/refused/bg": "#fee2e2",
  "outcome/refused/border": "#fca5a5",
  "outcome/redirected/bg": "#dbeafe",
  "outcome/redirected/border": "#93c5fd",
  "actor/threat/border": "#f87171",
} as const;

export type ColorToken = keyof typeof COLOR;
export const color = (token: ColorToken): string => COLOR[token];

/** The neutral colour every icon of the library is drawn in, as it is exported. */
export const ICON_INK = COLOR["infra/fg"];
/** An icon drawn in another colour: every stroke and fill in the neutral one takes `tint`, as a badge draws its icon in its text colour. */
export const tintIcon = (svg: string, tint: string): string => svg.replaceAll(ICON_INK, tint);

export type FontFamily = "Inter" | "JetBrains Mono";

export interface TextStyle {
  family: FontFamily;
  weight: 400 | 500 | 600;
  size: number;
  lineHeight: number;
  /** In pixels, between glyphs. */
  letterSpacing: number;
  upper: boolean;
}

const style = (family: FontFamily, weight: TextStyle["weight"], size: number, lineHeight: number, letterSpacing = 0, upper = false): TextStyle => ({
  family,
  weight,
  size,
  lineHeight,
  letterSpacing,
  upper,
});

/** The text styles, by what they set: a kind's label, a box's name, a Tag's text. */
export const TEXT = {
  /** Kinds, states, the eyebrow, a host's badge, the legend's heading: Inter Semi Bold 10/12, 6 %, upper case */
  label: style("Inter", 600, 10, 12, 0.6, true),
  boxName: style("JetBrains Mono", 500, 12, 16),
  tag: style("JetBrains Mono", 400, 11, 14),
  detail: style("JetBrains Mono", 400, 11, 14),
  hostName: style("Inter", 600, 13, 16),
  zoneName: style("Inter", 500, 11, 14),
  small: style("Inter", 500, 11, 14),
  count: style("Inter", 400, 12, 16),
  title: style("Inter", 600, 20, 28),
  summary: style("Inter", 400, 16, 24),
  /** Body/Small: what a check stops, a sender's caption */
  body: style("Inter", 400, 12, 16),
  /** An outcome's caption: Inter Regular 11/14 */
  caption: style("Inter", 400, 11, 14),
  /** An Action chip's word: JetBrains Mono Regular 11, its line as Figma sets it automatically */
  chip: style("JetBrains Mono", 400, 11, 15),
} as const;

/** How text is measured: the fonts' own advances and extents, through whoever holds the font files. */
export interface TextMeasure {
  /** The advance of the text in the style, letter spacing between its glyphs included. */
  width(text: string, style: TextStyle): number;
  /** The style's ascender and descender in pixels, the descender below zero. */
  extents(style: TextStyle): { ascender: number; descender: number };
}
