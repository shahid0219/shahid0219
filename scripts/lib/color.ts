// Colour helpers shared by the artwork generators.

export type RGB = [number, number, number];

export function hexToRgb(hex: string): RGB {
  const h = hex.replace("#", "");
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

export function clamp(v: number, lo = 0, hi = 1): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function mix(a: RGB, b: RGB, t: number): RGB {
  const k = clamp(t);
  return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

export function easeOutCubic(t: number): number {
  const k = clamp(t);
  return 1 - Math.pow(1 - k, 3);
}

export function easeInOutCubic(t: number): number {
  const k = clamp(t);
  return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
}

export function easeInCubic(t: number): number {
  const k = clamp(t);
  return k * k * k;
}

export function luminance([r, g, b]: RGB): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// --- OKLab (perceptual colour distance for palette snapping) --------------

function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

export function rgbToOklab([r, g, b]: RGB): [number, number, number] {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);
  const l = 0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb;
  const m = 0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb;
  const s = 0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb;
  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);
  return [
    0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  ];
}

export function oklabDistance(a: RGB, b: RGB): number {
  const A = rgbToOklab(a);
  const B = rgbToOklab(b);
  const dl = A[0] - B[0];
  const da = A[1] - B[1];
  const db = A[2] - B[2];
  // Weight lightness a little higher so tone separation reads clearly.
  return dl * dl * 1.25 + da * da + db * db;
}

export function snapToPalette(color: RGB, palette: RGB[]): RGB {
  let best = palette[0];
  let bestD = Infinity;
  for (const p of palette) {
    const d = oklabDistance(color, p);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

export function toCss([r, g, b]: RGB, alpha = 1): string {
  const c = (v: number) => Math.round(clamp(v, 0, 255));
  return alpha >= 1
    ? `rgb(${c(r)},${c(g)},${c(b)})`
    : `rgba(${c(r)},${c(g)},${c(b)},${alpha.toFixed(3)})`;
}
