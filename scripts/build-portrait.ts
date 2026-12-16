// Builds the animated monochrome pixel portrait (GIF + PNG poster) for both GitHub themes.
// Source: source/portrait.png, fitted to a square card without cropping.
//
// Storyboard (20 fps, 11.4 s seamless loop):
//   0.00 - 1.05  source portrait; a scanning line passes over it
//   1.05 - 1.65  the portrait pixelates into a 40 x 40 mosaic
//   1.65 - 2.25  mosaic blocks contract into separated squares
//   2.25 - 2.45  hold
//   2.45 - 3.80  squares fly together into a 40 x 7 contribution graph
//   3.80 - 4.40  cells pulse in a left-to-right wave; legend fades in
//   4.40 - 4.95  hold
//   4.95 - 6.67  each week-column unfolds into 40 rows, lighting the portrait
//   6.67 - 9.45  the pixel portrait holds with one slow specular sweep
//   9.45 - 10.45 the tiles close back into photo blocks
//   10.45 - 11.1 mosaic resolves into the source portrait -> frame 0 (seamless loop)
//
// Usage: bun run scripts/build-portrait.ts [--theme dark|light] [--skip-gif]
import { join } from "node:path";
import { mkdirSync, rmSync, statSync } from "node:fs";
import { Canvas } from "./lib/draw.ts";
import { encodePNG } from "./lib/png.ts";
import { encodeGif, type GifFrameInput } from "./lib/gif.ts";
import {
  type RGB, type Theme, clamp, lerp, mix, smoothstep, easeOutCubic, easeInOutCubic, luminance,
} from "./lib/color.ts";
import {
  SIZE, N, OFF, PITCH, CELL, RADIUS_CELL, CARD_RADIUS, STRIP_ROWS, STRIP_Y, STRIP_CELL, STRIP_RADIUS,
  PORTRAIT_COLS, PORTRAIT_ROWS, PORTRAIT_COL0, PORTRAIT_ROW0,
  PORTRAIT_W, PORTRAIT_H, PORTRAIT_X, PORTRAIT_Y,
  THEMES, buildPortrait, type PortraitData, type PortraitCell,
} from "./lib/portrait.ts";

const FPS = 20;
const DELAY_CS = 5; // 20 fps = 5 centiseconds per frame
const LOOP = 11.4;
const TOTAL_FRAMES = Math.round(LOOP * FPS); // 228

const T = {
  photoHold: 1.05,
  mosaicEnd: 1.65,
  hold1End: 2.45,
  flashStart: 3.84,
  legendInStart: 3.98,
  legendInEnd: 4.30,
  hold2End: 4.95,
  unfoldDur: 0.45,
  colStagger: 0.030,
  rowStagger: 0.0025,
  closeStart: 9.45,
  closeEnd: 10.45,
  unpixelEnd: 11.1,
};
const UNFOLD_END = T.hold2End + 39 * T.colStagger + 39 * T.rowStagger + T.unfoldDur; // ~6.67
const SPEC_START = 7.5;
const SPEC_END = 8.8;
const POSTER_TIME = 7.0;

const REP_ROW = Array.from({ length: STRIP_ROWS }, (_, k) => Math.floor(((k + 0.5) * N) / STRIP_ROWS));

function hash(a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

// 3 x 5 pixel glyphs for the contribution legend.
const GLYPHS: Record<string, string[]> = {
  L: ["100", "100", "100", "100", "111"],
  E: ["111", "100", "110", "100", "111"],
  S: ["111", "100", "111", "001", "111"],
  M: ["101", "111", "101", "101", "101"],
  O: ["111", "101", "101", "101", "111"],
  R: ["110", "101", "110", "101", "101"],
};

function drawPixelText(c: Canvas, text: string, x: number, y: number, scale: number, color: RGB, alpha: number): void {
  let cx = x;
  for (const ch of text) {
    const g = GLYPHS[ch];
    if (g) {
      for (let row = 0; row < 5; row++) {
        for (let col = 0; col < 3; col++) {
          if (g[row][col] === "1") c.fillRoundRect(cx + col * scale, y + row * scale, scale, scale, 0, color, alpha);
        }
      }
    }
    cx += 4 * scale;
  }
}

function drawLegend(c: Canvas, theme: Theme, alpha: number): void {
  if (alpha <= 0) return;
  const sq = 9, gap = 3, labelW = 4 * 8 - 2, innerGap = 10;
  const total = labelW + innerGap + (5 * sq + 4 * gap) + innerGap + labelW;
  const x = Math.round((SIZE - total) / 2);
  const y = STRIP_Y + STRIP_ROWS * PITCH + 26;
  drawPixelText(c, "LESS", x, y, 2, theme.legend, alpha);
  const sx = x + labelW + innerGap;
  for (let i = 0; i < 5; i++) {
    c.fillRoundRect(sx + i * (sq + gap), y, sq, sq, 2.2, mix(theme.legend, theme.greens[i], 0.25 + 0.75 * alpha), alpha);
  }
  drawPixelText(c, "MORE", sx + 5 * sq + 4 * gap + innerGap, y, 2, theme.legend, alpha);
}

function cellRect(cell: PortraitCell) {
  return { x: OFF + cell.c * PITCH, y: OFF + cell.r * PITCH, size: CELL };
}
function blockRect(cell: PortraitCell) {
  return { x: cell.c * (SIZE / N), y: cell.r * (SIZE / N), size: SIZE / N };
}
function stripRect(cell: PortraitCell) {
  return { x: OFF + cell.c * PITCH + 1, y: STRIP_Y + cell.band * PITCH + 1, size: STRIP_CELL };
}

function drawPhoto(c: Canvas, data: PortraitData): void {
  c.data.set(data.photo);
}

function drawScan(c: Canvas, t: number, theme: Theme): void {
  if (t < 0.13 || t > 1.0) return;
  const p = (t - 0.13) / 0.87;
  const y = lerp(26, SIZE - 26, easeInOutCubic(p));
  const peak = Math.pow(Math.sin(Math.PI * clamp(p)), 0.55);
  for (let dy = -30; dy <= 30; dy++) {
    const yy = y + dy;
    if (yy < 0 || yy > SIZE - 1) continue;
    const a = Math.exp(-(dy * dy) / (2 * 7.5 * 7.5)) * 0.5 * peak;
    if (a > 0.008) c.fillRoundRect(0, Math.floor(yy), SIZE, 1, 0, theme.scan, a);
  }
  c.fillRoundRect(0, Math.round(y) - 1, SIZE, 2, 0, theme.scan, 0.95 * peak);
  c.fillRoundRect(0, Math.round(y) - 1, SIZE, 1, 0, theme.specular, 0.35 * peak);
}

function drawMosaic(c: Canvas, data: PortraitData, s: number): void {
  if (s <= 1.02) {
    drawPhoto(c, data);
    return;
  }
  const cols = Math.max(1, Math.round(SIZE / s));
  for (let by = 0; by < cols; by++) {
    const y0 = Math.round((by * SIZE) / cols);
    const y1 = Math.round(((by + 1) * SIZE) / cols);
    for (let bx = 0; bx < cols; bx++) {
      const x0 = Math.round((bx * SIZE) / cols);
      const x1 = Math.round(((bx + 1) * SIZE) / cols);
      const col = data.integral.mean(x0, y0, x1, y1);
      c.fillRoundRect(x0, y0, x1 - x0, y1 - y0, 0, col);
    }
  }
}

function drawGapsStage(c: Canvas, data: PortraitData, t: number): void {
  // 1.65 -> 2.25: blocks contract into separate grid cells (centre-out wave).
  for (const cell of data.cells) {
    const u = (cell.c + 0.5) / N;
    const v = (cell.r + 0.5) / N;
    const d = clamp(Math.hypot(u - 0.5, (v - 0.42) * 0.9) / 0.72);
    const delay = 0.26 * d;
    const e = easeInOutCubic(clamp((t - T.mosaicEnd - delay) / 0.32));
    const b = blockRect(cell);
    const g = cellRect(cell);
    c.fillRoundRect(lerp(b.x, g.x, e), lerp(b.y, g.y, e), lerp(b.size, g.size, e), lerp(b.size, g.size, e), RADIUS_CELL * e, cell.photo);
  }
}

function drawStripStage(c: Canvas, data: PortraitData, t: number, theme: Theme): void {
  // 2.45 -> ~3.8: tiles converge into the contribution strip.
  const nonReps: Array<{ cell: PortraitCell; e: number }> = [];
  const reps: Array<{ cell: PortraitCell; e: number }> = [];
  for (const cell of data.cells) {
    const delay = 0.36 * (cell.c / (N - 1)) + 0.08 * hash(cell.r, cell.c);
    const e = easeInOutCubic(clamp((t - T.hold1End - delay) / 0.5));
    if (cell.r === REP_ROW[cell.band]) reps.push({ cell, e });
    else nonReps.push({ cell, e });
  }
  const drawTile = (cell: PortraitCell, e: number) => {
    const s = cellRect(cell);
    const d = stripRect(cell);
    const x = lerp(s.x, d.x, e);
    const y = lerp(s.y, d.y, e) - Math.sin(Math.PI * e) * 10 * (hash(cell.r + 7, cell.c + 3) - 0.5);
    const size = lerp(s.size, d.size, e);
    const col = mix(cell.photo, theme.greens[cell.level], smoothstep(0.05, 0.85, e));
    const alpha = cell.r === REP_ROW[cell.band] ? 1 : 1 - smoothstep(0.6, 1.0, e);
    c.fillRoundRect(x, y, size, size, lerp(RADIUS_CELL, STRIP_RADIUS, e), col, alpha);
  };
  for (const { cell, e } of nonReps) drawTile(cell, e);
  for (const { cell, e } of reps) drawTile(cell, e);

  // Landing pulse sweeping left to right.
  for (let k = 0; k < STRIP_ROWS; k++) {
    for (let cIdx = 0; cIdx < N; cIdx++) {
      const lp = (t - (T.flashStart + 0.011 * cIdx)) / 0.2;
      if (lp <= 0 || lp >= 1) continue;
      const pulse = Math.sin(Math.PI * lp);
      const cell = data.cells[REP_ROW[k] * N + cIdx];
      const d = stripRect(cell);
      const grow = 1.1 * pulse;
      const col = mix(theme.greens[cell.level], theme.flash, 0.6 * pulse);
      c.fillRoundRect(d.x - grow / 2, d.y - grow / 2, d.size + grow, d.size + grow, STRIP_RADIUS, col, 0.9 * pulse);
    }
  }
  drawLegend(c, theme, smoothstep(T.legendInStart, T.legendInEnd, t));
}

const visibleCache = new WeakMap<PortraitData, Uint8Array>();

function visibleMask(data: PortraitData, theme: Theme): Uint8Array {
  let m = visibleCache.get(data);
  if (!m) {
    m = new Uint8Array(N * N);
    for (let i = 0; i < N * N; i++) {
      m[i] = Math.abs(luminance(data.cells[i].pixel) - luminance(theme.portraitBg)) > 3.5 ? 1 : 0;
    }
    visibleCache.set(data, m);
  }
  return m;
}

function drawUnfoldStage(c: Canvas, data: PortraitData, t: number, theme: Theme): void {
  // 4.95 -> ~6.67: contribution columns unfold into the 40 x 40 portrait.
  for (const cell of data.cells) {
    const t0 = T.hold2End + cell.c * T.colStagger + cell.r * T.rowStagger;
    const p = clamp((t - t0) / T.unfoldDur);
    const e = easeOutCubic(p);
    const s = stripRect(cell);
    const d = cellRect(cell);
    const base = mix(theme.greens[cell.level], cell.pixel, smoothstep(0.08, 0.72, p));
    let col: RGB = base;
    if (p > 0.1 && p < 1) {
      const fp = clamp((p - 0.1) / 0.9);
      col = mix(base, theme.flash, 0.62 * Math.pow(Math.sin(Math.PI * fp), 1.25));
    }
    c.fillRoundRect(lerp(s.x, d.x, e), lerp(s.y, d.y, e), lerp(s.size, d.size, e), lerp(s.size, d.size, e), lerp(STRIP_RADIUS, RADIUS_CELL, e), col);
  }
  // Legend fades as the strip starts to unfold.
  if (t < T.hold2End + 0.3) drawLegend(c, theme, 1 - smoothstep(T.hold2End, T.hold2End + 0.3, t));

  // Specular sweep across the settled portrait.
  if (t >= SPEC_START && t <= SPEC_END) {
    const sweep = (t - SPEC_START) / (SPEC_END - SPEC_START);
    const pos = lerp(-0.25, 1.25, easeInOutCubic(sweep));
    const mask = visibleMask(data, theme);
    for (const cell of data.cells) {
      if (!mask[cell.r * N + cell.c]) continue;
      const q = (cell.c + cell.r) / (2 * (N - 1));
      const dq = q - pos;
      const glow = Math.exp(-(dq * dq) / (2 * 0.05 * 0.05)) * 0.32;
      if (glow < 0.01) continue;
      const d = cellRect(cell);
      c.addRoundRect(d.x, d.y, d.size, d.size, RADIUS_CELL, theme.specular, glow);
    }
  }
}

function drawCloseStage(c: Canvas, data: PortraitData, t: number): void {
  // 9.45 -> 10.45: portrait squares close back into photo blocks.
  for (const cell of data.cells) {
    const delay = 0.36 * ((N - 1 - cell.c) / (N - 1)) + 0.07 * hash(cell.c + 11, cell.r + 5);
    const e = easeInOutCubic(clamp((t - T.closeStart - delay) / 0.5));
    const g = cellRect(cell);
    const b = blockRect(cell);
    const col = mix(cell.pixel, cell.photo, smoothstep(0, 0.92, e));
    c.fillRoundRect(lerp(g.x, b.x, e), lerp(g.y, b.y, e), lerp(g.size, b.size, e), lerp(g.size, b.size, e), lerp(RADIUS_CELL, 0, e), col);
  }
}

// Light mode shows the monochrome portrait on a dark plate behind the portrait
// cells, so the black field and pixel gaps stay clean.
const PLATE = {
  x: OFF + PORTRAIT_COL0 * PITCH,
  y: OFF + PORTRAIT_ROW0 * PITCH,
  w: (PORTRAIT_COLS - 1) * PITCH + CELL,
  h: (PORTRAIT_ROWS - 1) * PITCH + CELL,
};
const SOURCE_PLATE = { x: PORTRAIT_X, y: PORTRAIT_Y, w: PORTRAIT_W, h: PORTRAIT_H };
function drawPortraitPlate(c: Canvas, theme: Theme, alpha: number, rect = PLATE): void {
  if (theme.key !== "light" || alpha <= 0) return;
  c.fillRoundRect(rect.x, rect.y, rect.w, rect.h, 0, theme.ramp[0], alpha);
}

function renderFrame(t: number, theme: Theme, data: PortraitData): Canvas {
  const c = new Canvas(SIZE, SIZE);
  c.clear(theme.bg);

  if (t >= T.mosaicEnd && t < T.hold1End) drawPortraitPlate(c, theme, 1);
  else if (t >= UNFOLD_END - 0.05 && t < T.closeStart) drawPortraitPlate(c, theme, smoothstep(UNFOLD_END - 0.05, UNFOLD_END + 0.3, t));
  else if (t >= T.closeStart && t < T.closeEnd) drawPortraitPlate(c, theme, 1, SOURCE_PLATE);

  if (t < T.mosaicEnd) drawPhoto(c, data);
  else if (t < T.hold1End) drawGapsStage(c, data, t);
  else if (t < T.hold2End) drawStripStage(c, data, t, theme);
  else if (t < T.closeStart) drawUnfoldStage(c, data, t, theme);
  else if (t < T.closeEnd) drawCloseStage(c, data, t);
  else if (t < T.unpixelEnd) {
    const p = clamp((t - T.closeEnd) / (T.unpixelEnd - T.closeEnd));
    drawMosaic(c, data, 16 - 15 * easeInOutCubic(p));
  } else drawPhoto(c, data);

  if (t < T.photoHold) drawScan(c, t, theme);

  // Card frame + rounded transparency mask.
  c.strokeRoundRect(0.8, 0.8, SIZE - 1.6, SIZE - 1.6, CARD_RADIUS - 0.8, 1.6, theme.border, 0.95);
  c.applyRoundMask(CARD_RADIUS);
  return c;
}

function seedsFor(theme: Theme): RGB[] {
  return [
    theme.bg, theme.border, theme.legend, theme.specular, theme.flash, theme.scan,
    ...theme.ramp, ...theme.greens,
  ];
}

const QA_FRAMES = [0, 28, 44, 60, 80, 92, 112, 140, 190, 224];

async function buildTheme(key: "dark" | "light", skipGif: boolean): Promise<void> {
  const root = join(import.meta.dir, "..");
  const theme = THEMES[key];
  const data = buildPortrait(theme);
  const tmpDir = join(root, ".tmp");
  mkdirSync(tmpDir, { recursive: true });
  const outDir = join(root, "assets", "portrait");
  mkdirSync(outDir, { recursive: true });

  const inputs: GifFrameInput[] = [];
  for (let i = 0; i < TOTAL_FRAMES; i++) {
    const t = i / FPS;
    const canvas = renderFrame(t, theme, data);
    inputs.push({ rgba: canvas.data, delayCs: DELAY_CS });
    if (QA_FRAMES.includes(i)) {
      await Bun.write(join(tmpDir, `frame-${key}-${String(i).padStart(3, "0")}.png`), encodePNG(SIZE, SIZE, canvas.data));
    }
  }

  // Static poster (portrait held, before the specular sweep).
  const poster = renderFrame(POSTER_TIME, theme, data);
  await Bun.write(join(outDir, `portrait-${key}.png`), encodePNG(SIZE, SIZE, poster.data));

  if (skipGif) {
    console.log(`[${key}] poster written, GIF skipped`);
    return;
  }

  const started = Date.now();
  const bits = key === "dark" ? 6 : 7; // 64 / 128 colour table entries
  const { gif, paletteSize } = encodeGif(SIZE, SIZE, inputs, {
    seeds: seedsFor(theme),
    maxColors: 1 << bits,
    bits,
    sampleStride: 2,
  });
  const gifPath = join(outDir, `portrait-${key}.gif`);
  await Bun.write(gifPath, gif);
  const kb = (statSync(gifPath).size / 1024).toFixed(0);
  console.log(`[${key}] ${gifPath} — ${kb} KB, ${TOTAL_FRAMES} frames, ${paletteSize} palette entries, ${((Date.now() - started) / 1000).toFixed(1)}s`);
}

const args = process.argv.slice(2);
const themeArg = args.includes("--theme") ? args[args.indexOf("--theme") + 1] : null;
const skipGif = args.includes("--skip-gif");

async function main() {
  console.log(`portrait source: source/portrait.png, grid ${N}x${N}, ${TOTAL_FRAMES} frames @ ${FPS} fps, loop ${LOOP}s`);
  for (const key of ["dark", "light"] as const) {
    if (themeArg && themeArg !== key) continue;
    await buildTheme(key, skipGif);
  }
  rmSync(join(import.meta.dir, "..", ".tmp", "frames-dark.rgba"), { force: true });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
