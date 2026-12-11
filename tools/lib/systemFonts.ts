import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import fontverter from "fontverter";
import * as hb from "harfbuzzjs";
import subsetFont from "subset-font";
import type { FontFamily, TextMeasure, TextStyle } from "../../src/core/system/svgTheme";

// The fonts a picture drawn without Figma is set in: Inter and JetBrains Mono, from the
// @fontsource packages (the SIL Open Font License), at the weights the library uses.
// HarfBuzz measures with them as Figma does; a picture embeds only the glyphs it draws,
// subset by subset-font, so the file stays small and the same text gives the same bytes.

const require = createRequire(import.meta.url);
const FILES: Record<string, string> = {
  "Inter 400": "@fontsource/inter/files/inter-latin-400-normal.woff2",
  "Inter 500": "@fontsource/inter/files/inter-latin-500-normal.woff2",
  "Inter 600": "@fontsource/inter/files/inter-latin-600-normal.woff2",
  "JetBrains Mono 400": "@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2",
  "JetBrains Mono 500": "@fontsource/jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff2",
};

/** The font files, whole, by "Inter 600": for a page that sets the scene's text itself. */
export function fontFiles(): Record<string, string> {
  return Object.fromEntries(Object.entries(FILES).map(([key, file]) => [key, require.resolve(file)]));
}

interface LoadedFont {
  family: FontFamily;
  /** The font's own family name (name ID 1), one per weight: "Inter SemiBold". */
  ownFamily: string;
  weight: number;
  sfnt: Buffer;
  font: hb.Font;
  upem: number;
  ascender: number;
  descender: number;
}

export interface Fonts {
  measure: TextMeasure;
  /** The @font-face rules for these glyphs, each font a WOFF2 subset in a data: URL. */
  fontFaces(glyphs: Map<string, Set<string>>): Promise<string>;
  /** The same subsets as TrueType, for a renderer that reads font files (resvg). */
  sfntSubsets(glyphs: Map<string, Set<string>>): Promise<Array<{ key: string; data: Buffer }>>;
  /** Each font's own family name, by "Inter 600": a renderer that matches files by name needs it. */
  ownFamily(key: string): string | undefined;
}

/** A TrueType font's name ID 1, the family it calls itself, from its Windows entry. */
function nameId1(sfnt: Buffer): string {
  const tables = sfnt.readUInt16BE(4);
  let name = -1;
  for (let i = 0, at = 12; i < tables; i++, at += 16) if (sfnt.toString("latin1", at, at + 4) === "name") name = sfnt.readUInt32BE(at + 8);
  if (name < 0) throw new Error("a font with no name table");
  const count = sfnt.readUInt16BE(name + 2);
  const strings = name + sfnt.readUInt16BE(name + 4);
  for (let i = 0; i < count; i++) {
    const record = name + 6 + i * 12;
    if (sfnt.readUInt16BE(record) !== 3 || sfnt.readUInt16BE(record + 6) !== 1) continue;
    const at = strings + sfnt.readUInt16BE(record + 10);
    return Buffer.from(sfnt.subarray(at, at + sfnt.readUInt16BE(record + 8))).swap16().toString("utf16le");
  }
  throw new Error("a font with no family name");
}

const keyOf = (style: { family: string; weight: number }): string => `${style.family} ${style.weight}`;

let loaded: Promise<Fonts> | undefined;

export function loadFonts(): Promise<Fonts> {
  loaded ??= (async () => {
    const fonts = new Map<string, LoadedFont>();
    for (const [key, file] of Object.entries(FILES)) {
      const sfnt = (await fontverter.convert(readFileSync(require.resolve(file)), "sfnt")) as Buffer;
      const face = new hb.Face(new hb.Blob(sfnt));
      const font = new hb.Font(face);
      const { ascender, descender } = font.hExtents();
      const [family, weight] = [key.replace(/ \d+$/, "") as FontFamily, Number(key.split(" ").pop())];
      fonts.set(key, { family, ownFamily: nameId1(sfnt), weight, sfnt, font, upem: face.upem, ascender, descender });
    }
    const get = (style: TextStyle): LoadedFont => {
      const f = fonts.get(keyOf(style));
      if (!f) throw new Error(`no font for ${keyOf(style)}: add it to tools/lib/systemFonts.ts`);
      return f;
    };
    const advances = new Map<string, number>();
    const measure: TextMeasure = {
      width(text, style) {
        const f = get(style);
        const key = `${keyOf(style)}\n${text}`;
        let units = advances.get(key);
        if (units === undefined) {
          const buffer = new hb.Buffer();
          buffer.addText(text);
          buffer.guessSegmentProperties();
          hb.shape(f.font, buffer);
          units = buffer.getGlyphPositions().reduce((sum, p) => sum + p.xAdvance, 0);
          advances.set(key, units);
        }
        return (units * style.size) / f.upem + style.letterSpacing * Math.max(0, [...text].length - 1);
      },
      extents(style) {
        const f = get(style);
        return { ascender: (f.ascender * style.size) / f.upem, descender: (f.descender * style.size) / f.upem };
      },
    };
    const subsets = async (glyphs: Map<string, Set<string>>, format: "woff2" | "sfnt"): Promise<Array<{ key: string; data: Buffer }>> => {
      const out: Array<{ key: string; data: Buffer }> = [];
      for (const key of [...glyphs.keys()].sort()) {
        const f = fonts.get(key);
        if (!f) continue;
        const text = [...(glyphs.get(key) as Set<string>)].sort().join("");
        out.push({ key, data: await subsetFont(f.sfnt, text, { targetFormat: format }) });
      }
      return out;
    };
    return {
      measure,
      async fontFaces(glyphs) {
        return (await subsets(glyphs, "woff2"))
          .map(({ key, data }) => {
            const f = fonts.get(key) as LoadedFont;
            return `@font-face{font-family:"${f.family}";font-weight:${f.weight};src:url(data:font/woff2;base64,${data.toString("base64")}) format("woff2")}`;
          })
          .join("");
      },
      sfntSubsets: (glyphs) => subsets(glyphs, "sfnt"),
      ownFamily: (key) => fonts.get(key)?.ownFamily,
    };
  })();
  return loaded;
}
