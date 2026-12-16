// Builds the animated editorial hero banner (SVG) in light and dark themes.
// Typography is converted to outlines so the artwork renders identically everywhere.
// Usage: bun run scripts/build-hero.ts
import { join } from "node:path";
import { mkdirSync, readFileSync } from "node:fs";
import * as opentypeNs from "opentype.js";
import {
  buildPortrait, THEMES, N, PORTRAIT_COL0, PORTRAIT_COLS, PORTRAIT_ROW0, PORTRAIT_ROWS,
  type Theme,
} from "./lib/portrait.ts";

const opentype: any = (opentypeNs as any).default ?? opentypeNs;
const W = 1440;
const H = 472;
const root = join(import.meta.dir, "..");
const FONT_DIR = join(root, "fonts");

function loadFont(file: string): any {
  const buf = readFileSync(join(FONT_DIR, file));
  return opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

const serif = loadFont("InstrumentSerif-Regular.ttf");
const serifItalic = loadFont("InstrumentSerif-Italic.ttf");
const mono = loadFont("DMMono-Regular.ttf");
const monoMedium = loadFont("DMMono-Medium.ttf");

function textPath(font: any, text: string, x: number, y: number, size: number, trackingEm = 0): { d: string; width: number } {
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

function letterPaths(font: any, text: string, x: number, y: number, size: number, trackingEm = 0): Array<{ ch: string; d: string }> {
  let cx = x;
  const out: Array<{ ch: string; d: string }> = [];
  let prev: any = null;
  for (const ch of text) {
    const glyph = font.charToGlyph(ch);
    if (prev) cx += (font.getKerningValue(prev, glyph) / font.unitsPerEm) * size;
    const d = glyph.getPath(cx, y, size).toPathData(2);
    out.push({ ch, d });
    cx += ((glyph.advanceWidth ?? 0) / font.unitsPerEm) * size + trackingEm * size;
    prev = glyph;
  }
  return out;
}

function measure(font: any, text: string, size: number, trackingEm = 0): number {
  return textPath(font, text, 0, 0, size, trackingEm).width;
}

interface HeroTheme {
  key: "dark" | "light";
  bg: string;
  ink: string;
  muted: string;
  hairline: string;
  accent: string;
  plateFrame: string;
  plateDim: number;
  sweep: string;
  sweepOpacity: number;
  gridCell: string;
  glow: string;
}

const HERO: Record<"dark" | "light", HeroTheme> = {
  dark: {
    key: "dark",
    bg: "#0B0D10",
    ink: "#F3E9DA",
    muted: "#8C8579",
    hairline: "#2A2F36",
    accent: "#F2B24C",
    plateFrame: "#2A2F36",
    plateDim: 0.16,
    sweep: "#FFD9A0",
    sweepOpacity: 0.55,
    gridCell: "#1B2027",
    glow: "#F2B24C",
  },
  light: {
    key: "light",
    bg: "#F2ECE1",
    ink: "#14110E",
    muted: "#7D7263",
    hairline: "#D5CAB6",
    accent: "#C8452C",
    plateFrame: "#D5CAB6",
    plateDim: 0.2,
    sweep: "#C8452C",
    sweepOpacity: 0.32,
    gridCell: "#E3D8C6",
    glow: "#C8452C",
  },
};

const PLATE_N = 12;

function buildHero(key: "dark" | "light"): string {
  const t = HERO[key];
  const theme: Theme = THEMES[key];
  const portrait = buildPortrait(theme);

  // --- Wordmark layout ------------------------------------------------
  const nameLeft = 64;
  const baseline = 288;
  let size = 310;
  const tracking = -0.005;
  let letters = letterPaths(serif, "SHAHID", nameLeft, baseline, size, tracking);
  const maxNameWidth = 1040;
  let nameWidth = 0;
  {
    let w = 0;
    for (let i = 0; i < "SHAHID".length; i++) {
      const g = serif.charToGlyph("SHAHID"[i]);
      w += ((g.advanceWidth ?? 0) / serif.unitsPerEm) * size + tracking * size;
    }
    nameWidth = w;
  }
  if (nameWidth > maxNameWidth) {
    size = Math.floor((size * maxNameWidth) / nameWidth);
    letters = letterPaths(serif, "SHAHID", nameLeft, baseline, size, tracking);
    nameWidth = measure(serif, "SHAHID", size, tracking);
  }

  // --- Plate geometry ---------------------------------------------------
  const plateSize = 208;
  const plateX = 1178;
  const plateY = 84;
  const inner = PLATE_N * 15 - 3; // cell 12 + gap 3 => 177
  const innerX = plateX + (plateSize - inner) / 2;
  const innerY = plateY + (plateSize - inner) / 2;
  const cell = 12;
  const pitch = 15;

  // Sample the portrait region of the 40 x 40 grid as a 12 x 12 plate.
  const plateCells: Array<{ x: number; y: number; fill: string; delay: string }> = [];
  for (let r = 0; r < PLATE_N; r++) {
    for (let c = 0; c < PLATE_N; c++) {
      const r0 = PORTRAIT_ROW0 + Math.floor((r * PORTRAIT_ROWS) / PLATE_N);
      const r1 = Math.max(r0 + 1, PORTRAIT_ROW0 + Math.floor(((r + 1) * PORTRAIT_ROWS) / PLATE_N));
      const c0 = PORTRAIT_COL0 + Math.floor((c * PORTRAIT_COLS) / PLATE_N);
      const c1 = Math.max(c0 + 1, PORTRAIT_COL0 + Math.floor(((c + 1) * PORTRAIT_COLS) / PLATE_N));
      let pr = 0, pg = 0, pb = 0, pl = 0, count = 0;
      for (let rr = r0; rr < r1; rr++) {
        for (let cc = c0; cc < c1; cc++) {
          const cell = portrait.cells[rr * N + cc];
          pr += cell.pixel[0];
          pg += cell.pixel[1];
          pb += cell.pixel[2];
          pl += 0.2126 * cell.photo[0] + 0.7152 * cell.photo[1] + 0.0722 * cell.photo[2];
          count++;
        }
      }
      const px = [pr / count, pg / count, pb / count];
      // The source's near-black background stays as the quiet plate grid.
      const fill = pl / count < 12
        ? t.gridCell
        : `#${px.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
      const diag = (c + r) / (2 * (PLATE_N - 1)); // 0 .. 1
      const delay = -(diag * 3.4 + 0.4).toFixed(2);
      plateCells.push({ x: innerX + c * pitch, y: innerY + r * pitch, fill, delay });
    }
  }

  // --- Text blocks -------------------------------------------------------
  const topLeft = textPath(monoMedium, "PORTFOLIO — N° 01 / 2026", 64, 54, 13, 0.14);
  const topRight = textPath(monoMedium, "BUILDING IN PUBLIC — EST. 2025", 0, 54, 13, 0.14);
  topRight.d = textPath(monoMedium, "BUILDING IN PUBLIC — EST. 2025", W - 64 - topRight.width, 54, 13, 0.14).d;

  const roleY = 362;
  const role = textPath(monoMedium, "DEVELOPER  ·  CREATIVE TECHNOLOGIST  ·  BUILDER", 64 + 26, roleY, 15, 0.2);

  const tagline = textPath(serifItalic, "Software with a point of view.", 64, 408, 26, 0.005);
  const caption = textPath(mono, "FIG. 01 — SELF, IN SQUARES", 0, plateY + plateSize + 26, 11, 0.16);
  caption.d = textPath(mono, "FIG. 01 — SELF, IN SQUARES", plateX + plateSize / 2 - caption.width / 2, plateY + plateSize + 26, 11, 0.16).d;

  const cornerLen = 9;
  const frameInset = 0.75;
  const cornerTicks = (x: number, y: number, s: number) => {
    const L = cornerLen;
    return [
      `M${x} ${y + L} L${x} ${y} L${x + L} ${y}`,
      `M${x + s - L} ${y} L${x + s} ${y} L${x + s} ${y + L}`,
      `M${x + s} ${y + s - L} L${x + s} ${y + s} L${x + s - L} ${y + s}`,
      `M${x + L} ${y + s} L${x} ${y + s} L${x} ${y + s - L}`,
    ].join(" ");
  };

  const nameDefs = letters.map((l, i) => `<path id="n${i}" d="${l.d}"/>`).join("");
  const nameUses = letters
    .map((l, i) => {
      const fill = i === 4 ? t.accent : t.ink; // the "I" is the accent
      const delay = (0.06 + i * 0.07).toFixed(2);
      return `<use href="#n${i}" fill="${fill}" class="ltr" style="animation-delay:${delay}s"/>`;
    })
    .join("");
  const clipUses = letters.map((_, i) => `<use href="#n${i}"/>`).join("");

  const sweepX = nameLeft - 260;
  const sweepW = 190;

  const cells = plateCells
    .map(
      (c) =>
        `<rect x="${c.x.toFixed(1)}" y="${c.y.toFixed(1)}" width="${cell}" height="${cell}" rx="1.6" fill="${c.fill}" class="cell" style="animation-delay:${c.delay}s"/>`,
    )
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="title desc">
<title id="title">SHAHID — Developer | Creative Technologist | Builder</title>
<desc id="desc">Editorial banner: the name SHAHID in a large serif, the role line Developer, Creative Technologist, Builder, and a small pixel plate sampled from the pixel portrait that lights up in a diagonal wave.</desc>
<defs>
${nameDefs}
<clipPath id="wordClip">${clipUses}</clipPath>
<linearGradient id="sweepGrad" x1="0" y1="0" x2="1" y2="0">
<stop offset="0" stop-color="${t.sweep}" stop-opacity="0"/>
<stop offset="0.5" stop-color="${t.sweep}" stop-opacity="${t.sweepOpacity}"/>
<stop offset="1" stop-color="${t.sweep}" stop-opacity="0"/>
</linearGradient>
<radialGradient id="plateGlow" cx="0.5" cy="0.5" r="0.62">
<stop offset="0" stop-color="${t.glow}" stop-opacity="${key === "dark" ? 0.14 : 0.09}"/>
<stop offset="1" stop-color="${t.glow}" stop-opacity="0"/>
</radialGradient>
<style>
.ltr{animation:rise 1.05s cubic-bezier(.16,1,.3,1) both}
@keyframes rise{from{opacity:0;transform:translateY(30px)}to{opacity:1;transform:translateY(0)}}
.sweep{animation:sweep 7.5s cubic-bezier(.45,0,.2,1) infinite;transform-box:fill-box}
@keyframes sweep{0%{transform:translateX(0) skewX(-18deg)}16%{transform:translateX(${W + 620}px) skewX(-18deg)}100%{transform:translateX(${W + 620}px) skewX(-18deg)}}
.cell{opacity:${t.plateDim};animation:pulse 5.2s linear infinite}
@keyframes pulse{0%{opacity:${t.plateDim}}7%{opacity:1}20%{opacity:1}34%{opacity:${t.plateDim}}100%{opacity:${t.plateDim}}}
.dot{animation:blink 2.4s ease-in-out infinite}
@keyframes blink{0%,100%{opacity:1}50%{opacity:.25}}
.line{animation:draw 1.4s cubic-bezier(.16,1,.3,1) both;transform-origin:left center}
@keyframes draw{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@media (prefers-reduced-motion: reduce){*{animation:none !important}}
</style>
</defs>

<rect width="${W}" height="${H}" fill="${t.bg}"/>

<!-- frame rules -->
<line x1="64" y1="28" x2="1376" y2="28" stroke="${t.hairline}" stroke-width="1"/>
<line x1="64" y1="446" x2="1376" y2="446" stroke="${t.hairline}" stroke-width="1"/>

<!-- top labels -->
<path d="${topLeft.d}" fill="${t.muted}"/>
<path d="${topRight.d}" fill="${t.muted}"/>

<!-- wordmark -->
${nameUses}
<g clip-path="url(#wordClip)">
<rect class="sweep" x="${sweepX}" y="56" width="${sweepW}" height="304" fill="url(#sweepGrad)"/>
</g>

<!-- rule under the name -->
<line class="line" x1="64" y1="326" x2="1376" y2="326" stroke="${t.hairline}" stroke-width="1" style="animation-delay:.35s"/>

<!-- role line -->
<rect class="dot" x="64" y="${roleY - 11}" width="11" height="11" rx="1.5" fill="${t.accent}"/>
<path d="${role.d}" fill="${t.ink}" opacity="0.92"/>
<path d="${tagline.d}" fill="${t.muted}"/>

<!-- pixel plate -->
<circle cx="${plateX + plateSize / 2}" cy="${plateY + plateSize / 2}" r="180" fill="url(#plateGlow)"/>
<rect x="${plateX + frameInset}" y="${plateY + frameInset}" width="${plateSize - frameInset * 2}" height="${plateSize - frameInset * 2}" rx="6" fill="none" stroke="${t.plateFrame}" stroke-width="1.5"/>
<path d="${cornerTicks(plateX - 5, plateY - 5, plateSize + 10)}" fill="none" stroke="${t.accent}" stroke-width="1.5" opacity="0.85"/>
${cells}
<path d="${caption.d}" fill="${t.muted}"/>

</svg>
`;
}

const preview = process.argv.includes("--preview");
const outDir = join(root, preview ? ".tmp" : "assets");
mkdirSync(outDir, { recursive: true });
const QA_STYLE = `<style>*{animation:none !important}.cell{opacity:1 !important}.ltr{opacity:1 !important;transform:none !important}.line{transform:none !important}</style>`;
for (const key of ["dark", "light"] as const) {
  let svg = buildHero(key);
  if (preview) svg = svg.replace("</defs>", QA_STYLE + "</defs>");
  const path = join(outDir, preview ? `preview-hero-${key}.svg` : `hero-${key}.svg`);
  await Bun.write(path, svg);
  console.log(`wrote ${path} (${(svg.length / 1024).toFixed(1)} KB)`);
}
