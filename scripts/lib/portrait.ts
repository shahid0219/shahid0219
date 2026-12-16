// Portrait data: photo crop, pixel-art colour mapping and contribution levels.
import { join } from "node:path";
import { type RGB, hexToRgb, mix, snapToPalette, smoothstep, luminance, clamp, lerp } from "./color.ts";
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

// Source crop in portrait-01.jpg (522 x 906): head and shoulders, centred.
export const CROP = { x: 104, y: 88, w: 264, h: 264 };

export interface Theme {
  key: "dark" | "light";
  bg: RGB;
  border: RGB;
  pixelPalette: RGB[];
  ramp: RGB[]; // duotone screenprint ramp (dark -> light)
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
    pixelPalette: [
      "#0B0D10", "#15181D", "#22262D", "#343941",
      "#120E0C", "#241A16", "#3B2A22", "#5E3626",
      "#86492E", "#AE5F37", "#D1804A", "#EEA76B",
      "#FAD2A3", "#FFF0D8",
      "#2F282D", "#4A3F45", "#695A61", "#8B797F", "#AC979B",
    ].map(hexToRgb),
    ramp: [
      "#0B0D10", "#18120F", "#2C1C16", "#48281B", "#6A3620",
      "#8F4A28", "#B45F33", "#D57C42", "#EDA05E", "#FBC98A", "#FFF0D2",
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
    pixelPalette: [
      "#F2ECE1", "#E7DDCD", "#D5C8B4", "#BCAD96",
      "#221D1A", "#3A2E28", "#5A382A", "#7E4A34",
      "#A25F42", "#C57E57", "#E0A47C", "#F1C8A4",
      "#FAE7D0", "#FFFAF2",
      "#6A5A55", "#8E7B75", "#B29E97", "#D0BDB6",
    ].map(hexToRgb),
    ramp: [
      "#F2ECE1", "#E7DAC7", "#D8C3AA", "#C4A788", "#A98767",
      "#896850", "#6A4D3B", "#4D372C", "#342620", "#221915", "#15100D",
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
  photo: RGB; // natural average colour of the photo cell
  pixel: RGB; // theme-snapped pixel-art colour
  level: number; // 0..4 contribution level
}

export interface PortraitData {
  photo: Uint8Array; // 640 x 640 RGBA crop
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

export function loadPhoto(crop = CROP): { rgba: Uint8Array; integral: IntegralImage } {
  const root = join(import.meta.dir, "..", "..");
  const src = join(root, "source", "photos", "portrait-01.jpg");
  const rgba = runMagick([
    src, "-auto-orient",
    "-crop", `${crop.w}x${crop.h}+${crop.x}+${crop.y}`, "+repage",
    "-resize", `${SIZE}x${SIZE}!`,
    "-depth", "8", "rgba:-",
  ]);
  if (rgba.length !== SIZE * SIZE * 4) {
    throw new Error(`unexpected crop size: ${rgba.length}`);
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

export function buildPortrait(theme: Theme, mode: "ramp" | "color" = "ramp"): PortraitData {
  const { rgba, integral } = loadPhoto();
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

      let pixel: RGB;
      if (mode === "ramp") {
        // Luminance drives a warm screenprint ramp; the room fades into the card.
        let lum = luminance(photo);
        lum = clamp(128 + (lum - 128) * 1.16, 0, 255);
        const lit = lerp(bgLum, lum, Math.pow(w, 0.72));
        const lo = luminance(theme.ramp[0]);
        const hi = luminance(theme.ramp[theme.ramp.length - 1]);
        let t = clamp((lit - lo) / (hi - lo));
        // Slightly open the shadows so the hair and glasses stay readable.
        t = Math.pow(t, 0.92);
        const idx = Math.round(t * (theme.ramp.length - 1));
        pixel = theme.ramp[idx];
      } else {
        const graded: RGB = [
          clamp(128 + (photo[0] - 128) * 1.08 + 4, 0, 255),
          clamp(128 + (photo[1] - 128) * 1.05, 0, 255),
          clamp(128 + (photo[2] - 128) * 1.0 - 2, 0, 255),
        ];
        const target = mix(theme.portraitBg, graded, Math.pow(w, 0.78));
        pixel = snapToPalette(target, theme.pixelPalette);
      }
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
