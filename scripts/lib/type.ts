// Font loading + text-to-SVG-path helpers (opentype.js).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as opentypeNs from "opentype.js";

const opentype: any = (opentypeNs as any).default ?? opentypeNs;

export interface Fonts {
  serif: any;
  serifItalic: any;
  monoRegular: any;
  monoMedium: any;
}

export function loadFonts(fontDir: string): Fonts {
  const load = (file: string) => {
    const buf = readFileSync(join(fontDir, file));
    return opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  };
  return {
    serif: load("InstrumentSerif-Regular.ttf"),
    serifItalic: load("InstrumentSerif-Italic.ttf"),
    monoRegular: load("DMMono-Regular.ttf"),
    monoMedium: load("DMMono-Medium.ttf"),
  };
}

export function textPath(font: any, text: string, x: number, y: number, size: number, trackingEm = 0): { d: string; width: number } {
  let cx = x;
  const parts: string[] = [];
  let prev: any = null;
  for (const ch of text) {
    const glyph = font.charToGlyph(ch);
    const adv = ((glyph.advanceWidth ?? 0) / font.unitsPerEm) * size;
    if (prev) cx += (font.getKerningValue(prev, glyph) / font.unitsPerEm) * size;
    parts.push(glyph.getPath(cx, y, size).toPathData(2));
    cx += adv + trackingEm * size;
    prev = glyph;
  }
  return { d: parts.join(" "), width: cx - x - trackingEm * size };
}

export function measure(font: any, text: string, size: number, trackingEm = 0): number {
  return textPath(font, text, 0, 0, size, trackingEm).width;
}

export function rightAligned(font: any, text: string, rightX: number, y: number, size: number, trackingEm = 0): string {
  const w = measure(font, text, size, trackingEm);
  return textPath(font, text, rightX - w, y, size, trackingEm).d;
}

export function centered(font: any, text: string, centerX: number, y: number, size: number, trackingEm = 0): string {
  const w = measure(font, text, size, trackingEm);
  return textPath(font, text, centerX - w / 2, y, size, trackingEm).d;
}
