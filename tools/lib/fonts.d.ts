// Types for the two font tools tools/lib/systemFonts.ts uses, which ship none that TypeScript can import.

declare module "subset-font" {
  function subsetFont(font: Buffer, text: string, options?: { targetFormat?: "sfnt" | "woff" | "woff2" | "truetype" }): Promise<Buffer>;
  export default subsetFont;
}

declare module "fontverter" {
  const fontverter: { convert(buf: Buffer, toFormat: "truetype" | "sfnt" | "woff" | "woff2", fromFormat?: string): Promise<Buffer> };
  export default fontverter;
}
