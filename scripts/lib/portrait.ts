// Portrait data: monochrome portrait fit, tone mapping and contribution levels.
import { join } from "node:path";
import { type RGB, hexToRgb, smoothstep, luminance, clamp, lerp } from "./color.ts";
import { IntegralImage } from "./draw.ts";

export const SIZE = 640; // canvas edge in px
export const N = 40; // portrait grid is N x N cells
export const BLOCK = SIZE / N; // 16 px: cell size while the photo is mosaic
export const PITCH = 15;
export const CELL = 13;
export const RADIUS_CELL = 1.6;
export const OFF = 21; // grid origin (598 px wide, centred)
export const STRIP_ROWS = 7;
export const STRIP_Y = Math.round((SIZE - (STRIP_ROWS * PITCH - 2)) / 2); // 269
export const STRIP_CELL = 11;
export const STRIP_RADIUS = 2.6;
export const CARD_RADIUS = 28;
export const SOURCE_W = 237;
export const SOURCE_H = 410;
// Fits inside 22 grid columns and 38 grid rows so cell averages stay clean.
export const PORTRAIT_COLS = 22;
export const PORTRAIT_ROWS = 38;
export const PORTRAIT_COL0 = (N - PORTRAIT_COLS) / 2; // 9
export const PORTRAIT_ROW0 = (N - PORTRAIT_ROWS) / 2; // 1
export const PORTRAIT_W = PORTRAIT_COLS * BLOCK; // 352
export const PORTRAIT_H = PORTRAIT_ROWS * BLOCK; // 608
export const PORTRAIT_X = (SIZE - PORTRAIT_W) / 2; // 144
export const PORTRAIT_Y = (SIZE - PORTRAIT_H) / 2; // 16

export interface Theme {
  key: "dark" | "light";
  bg: RGB;
  border: RGB;
  ramp: RGB[]; // monochrome ramp (dark -> light)
  greens: RGB[]; // [empty, level1..4]
  legend: RGB;
  specular: RGB;
  scan: RGB;
  flash: RGB;
  portraitBg: RGB;
}

export const THEMES: Record<"dark" | "light", Theme> = {
  dark: {
    key: "dark",
    bg: hexToRgb("#0B0D10"),
    border: hexToRgb("#2C323B"),
    portraitBg: hexToRgb("#0B0D10"),
    ramp: [
      "#0B0D10", "#15171A", "#23272B", "#34383C", "#484C50",
      "#5F6265", "#77797A", "#928F8B", "#AEAAA2", "#D0C8BA", "#F5EDDF",
    ].map(hexToRgb),
    greens: ["#161B22", "#0E4429", "#006D32", "#26A641", "#39D353"].map(hexToRgb),
    legend: hexToRgb("#7C858F"),
    specular: hexToRgb("#FFF3DF"),
    scan: hexToRgb("#F2B24C"),
    flash: hexToRgb("#FFF4DC"),
  },
  light: {
    key: "light",
    bg: hexToRgb("#F2ECE1"),
    border: hexToRgb("#D6CBB8"),
    portraitBg: hexToRgb("#F2ECE1"),
    ramp: [
      "#0B0D10", "#16171A", "#25262A", "#37393C", "#4B4D50",
      "#626466", "#7A7B7B", "#959490", "#B0AEA7", "#D0CABE", "#F2ECE1",
    ].map(hexToRgb),
    greens: ["#E3D9C8", "#A7DCB4", "#5CC777", "#2E9E52", "#1D6B38"].map(hexToRgb),
    legend: hexToRgb("#8A7D6C"),
    specular: hexToRgb("#FFFFFF"),
    scan: hexToRgb("#C8452C"),
    flash: hexToRgb("#FFFFFF"),
  },
};

export interface PortraitCell {
  r: number;
  c: number;
  band: number; // 0..6 contribution row
  photo: RGB; // natural average colour of the source cell
  pixel: RGB; // theme-mapped monochrome pixel-art colour
  level: number; // 0..4 contribution level
}

export interface PortraitData {
  photo: Uint8Array; // 640 x 640 RGBA source fit
  integral: IntegralImage;
  cells: PortraitCell[]; // indexed r * N + c
  bands: number[]; // N * STRIP_ROWS brightness values
}

function runMagick(args: string[]): Uint8Array {
  const proc = Bun.spawnSync(["magick", ...args], { stdout: "pipe", stderr: "pipe" });
  if (proc.exitCode !== 0) {
    throw new Error(`magick failed: ${new TextDecoder().decode(proc.stderr)}`);
  }
  return new Uint8Array(proc.stdout);
}

// Fits the supplied 237 x 410 portrait to the 640 x 640 square on the theme
// canvas colour, preserving the full portrait without cropping.
export function loadPhoto(background: RGB): { rgba: Uint8Array; integral: IntegralImage } {
  const root = join(import.meta.dir, "..", "..");
  const src = join(root, "source", "portrait.png");
  const bg = `#${background.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
  const rgba = runMagick([
    src, "-auto-orient",
    "-filter", "Lanczos",
    "-resize", `${PORTRAIT_W}x${PORTRAIT_H}!`,
    "-background", bg,
    "-gravity", "center",
    "-extent", `${SIZE}x${SIZE}`,
    "-depth", "8", "rgba:-",
  ]);
  if (rgba.length !== SIZE * SIZE * 4) {
    throw new Error(`unexpected fitted size: ${rgba.length}`);
  }
  return { rgba, integral: new IntegralImage(rgba, SIZE, SIZE) };
}

// Vignette weight: lit around the face and chest, fading to the card colour.
function vignette(u: number, v: number): number {
  const dx = (u - 0.5) / 0.45;
  const ry = v < 0.46 ? 0.46 : 0.62;
  const dy = (v - 0.46) / ry;
  const d = Math.hypot(dx, dy);
  return 1 - smoothstep(0.62, 1.02, d);
}

export function buildPortrait(theme: Theme): PortraitData {
  const { rgba, integral } = loadPhoto(theme.bg);
  const cells: PortraitCell[] = new Array(N * N);
  const bandSums = new Array<number>(N * STRIP_ROWS).fill(0);
  const bandCounts = new Array<number>(N * STRIP_ROWS).fill(0);
  const bgLum = luminance(theme.portraitBg);

  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      const x0 = c * BLOCK, y0 = r * BLOCK;
      const photo = integral.mean(x0, y0, x0 + BLOCK, y0 + BLOCK);
      const w = vignette((c + 0.5) / N, (r + 0.5) / N);
      const band = Math.min(STRIP_ROWS - 1, Math.floor((r * STRIP_ROWS) / N));
      const bIndex = band * N + c;
      bandSums[bIndex] += luminance(photo);
      bandCounts[bIndex] += 1;

      // Luminance drives a monochrome ramp. Dark mode fades the outer field into
      // the card; light mode keeps the portrait's dark field on the paper card.
      let lum = luminance(photo);
      lum = clamp(128 + (lum - 128) * 1.16, 0, 255);
      const lit = theme.key === "dark" ? lerp(bgLum, lum, Math.pow(w, 0.72)) : lum;
      const lo = luminance(theme.ramp[0]);
      const hi = luminance(theme.ramp[theme.ramp.length - 1]);
      let t = clamp((lit - lo) / (hi - lo));
      // Slightly open the shadows so the hair and glasses stay readable.
      t = Math.pow(t, 0.92);
      const idx = Math.round(t * (theme.ramp.length - 1));
      const pixel = theme.ramp[idx];
      cells[r * N + c] = { r, c, band, photo, pixel, level: 0 };
    }
  }

  const bands: number[] = [];
  for (let i = 0; i < N * STRIP_ROWS; i++) bands.push(bandSums[i] / bandCounts[i]);
  const sorted = [...bands].sort((a, b) => a - b);
  const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  const t = [q(0.16), q(0.36), q(0.58), q(0.8)];
  for (const cell of cells) {
    const v = bands[cell.band * N + cell.c];
    let level = 0;
    for (let k = 0; k < 4; k++) if (v >= t[k]) level = k + 1;
    cell.level = level;
  }
  return { photo: rgba, integral, cells, bands };
}
