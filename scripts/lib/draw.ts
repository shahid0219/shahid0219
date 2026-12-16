// Small software rasteriser: RGBA framebuffer, alpha blending, rounded rects.
import { type RGB, clamp } from "./color.ts";

export class Canvas {
  readonly w: number;
  readonly h: number;
  readonly data: Uint8ClampedArray;

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.data = new Uint8ClampedArray(w * h * 4);
  }

  clear(color?: RGB, alpha = 1): void {
    const d = this.data;
    if (!color) {
      d.fill(0);
      return;
    }
    const [r, g, b] = color;
    const a = Math.round(clamp(alpha) * 255);
    for (let i = 0; i < d.length; i += 4) {
      d[i] = r;
      d[i + 1] = g;
      d[i + 2] = b;
      d[i + 3] = a;
    }
  }

  copyFrom(src: Canvas): void {
    this.data.set(src.data);
  }

  private blend(x: number, y: number, r: number, g: number, b: number, a: number): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || a <= 0) return;
    const i = (y * this.w + x) * 4;
    const d = this.data;
    if (a >= 1) {
      d[i] = r;
      d[i + 1] = g;
      d[i + 2] = b;
      d[i + 3] = 255;
      return;
    }
    const ia = 1 - a;
    const da = d[i + 3] / 255;
    const oa = a + da * ia;
    if (oa <= 0) return;
    d[i] = (r * a + d[i] * da * ia) / oa;
    d[i + 1] = (g * a + d[i + 1] * da * ia) / oa;
    d[i + 2] = (b * a + d[i + 2] * da * ia) / oa;
    d[i + 3] = oa * 255;
  }

  // Anti-aliased rounded rectangle, float coordinates. rad=0 gives a square.
  fillRoundRect(x: number, y: number, w: number, h: number, rad: number, color: RGB, alpha = 1): void {
    if (w <= 0 || h <= 0 || alpha <= 0) return;
    const r = Math.max(0, Math.min(rad, w / 2, h / 2));
    const x0 = Math.max(0, Math.floor(x - 1));
    const y0 = Math.max(0, Math.floor(y - 1));
    const x1 = Math.min(this.w, Math.ceil(x + w + 1));
    const y1 = Math.min(this.h, Math.ceil(y + h + 1));
    const cx = x + w / 2;
    const cy = y + h / 2;
    const hx = w / 2 - r;
    const hy = h / 2 - r;
    const [cr, cg, cb] = color;
    for (let py = y0; py < y1; py++) {
      const pyc = py + 0.5 - cy;
      const ay = Math.abs(pyc) - hy;
      for (let px = x0; px < x1; px++) {
        const pxc = px + 0.5 - cx;
        const ax = Math.abs(pxc) - hx;
        let dist: number;
        if (ax > 0 && ay > 0) dist = Math.hypot(ax, ay) - r;
        else dist = Math.max(ax, ay) - r;
        const cov = clamp(0.5 - dist);
        if (cov > 0) this.blend(px, py, cr, cg, cb, alpha * cov);
      }
    }
  }

  // Additive/soft light blend of a colour over a rounded rect (no AA needed for overlays).
  addRoundRect(x: number, y: number, w: number, h: number, rad: number, color: RGB, alpha = 1): void {
    if (w <= 0 || h <= 0 || alpha <= 0) return;
    const r = Math.max(0, Math.min(rad, w / 2, h / 2));
    const x0 = Math.max(0, Math.floor(x - 1));
    const y0 = Math.max(0, Math.floor(y - 1));
    const x1 = Math.min(this.w, Math.ceil(x + w + 1));
    const y1 = Math.min(this.h, Math.ceil(y + h + 1));
    const cx = x + w / 2;
    const cy = y + h / 2;
    const hx = w / 2 - r;
    const hy = h / 2 - r;
    const [cr, cg, cb] = color;
    const d = this.data;
    for (let py = y0; py < y1; py++) {
      const ay = Math.abs(py + 0.5 - cy) - hy;
      for (let px = x0; px < x1; px++) {
        const ax = Math.abs(px + 0.5 - cx) - hx;
        const dist = ax > 0 && ay > 0 ? Math.hypot(ax, ay) - r : Math.max(ax, ay) - r;
        const cov = clamp(0.5 - dist) * alpha;
        if (cov <= 0) continue;
        const i = (py * this.w + px) * 4;
        d[i] = d[i] + (cr - d[i]) * cov;
        d[i + 1] = d[i + 1] + (cg - d[i + 1]) * cov;
        d[i + 2] = d[i + 2] + (cb - d[i + 2]) * cov;
      }
    }
  }

  // Multiply alpha channel by an anti-aliased rounded-rectangle mask (card shape).
  applyRoundMask(rad: number): void {
    const { w, h, data } = this;
    const hx = w / 2 - rad;
    const hy = h / 2 - rad;
    const cx = w / 2;
    const cy = h / 2;
    for (let y = 0; y < h; y++) {
      const ay = Math.abs(y + 0.5 - cy) - hy;
      for (let x = 0; x < w; x++) {
        const ax = Math.abs(x + 0.5 - cx) - hx;
        const dist = ax > 0 && ay > 0 ? Math.hypot(ax, ay) - rad : Math.max(ax, ay) - rad;
        const cov = clamp(0.5 - dist);
        if (cov < 1) data[(y * w + x) * 4 + 3] = Math.round(data[(y * w + x) * 4 + 3] * cov);
      }
    }
  }

  // Stroke of a rounded rectangle (anti-aliased, centred on the path).
  strokeRoundRect(x: number, y: number, w: number, h: number, rad: number, width: number, color: RGB, alpha = 1): void {
    const half = width / 2;
    const outer = { x: x - half, y: y - half, w: w + width, h: h + width, r: rad + half };
    const inner = { x: x + half, y: y + half, w: w - width, h: h - width, r: Math.max(0, rad - half) };
    const sdf = (px: number, py: number, b: typeof outer) => {
      const ax = Math.abs(px - (b.x + b.w / 2)) - (b.w / 2 - b.r);
      const ay = Math.abs(py - (b.y + b.h / 2)) - (b.h / 2 - b.r);
      return ax > 0 && ay > 0 ? Math.hypot(ax, ay) - b.r : Math.max(ax, ay) - b.r;
    };
    const [cr, cg, cb] = color;
    for (let py = Math.floor(outer.y); py <= Math.ceil(outer.y + outer.h); py++) {
      for (let px = Math.floor(outer.x); px <= Math.ceil(outer.x + outer.w); px++) {
        if (px < 0 || py < 0 || px >= this.w || py >= this.h) continue;
        const dOut = sdf(px + 0.5, py + 0.5, outer);
        const dIn = sdf(px + 0.5, py + 0.5, inner);
        const cov = clamp(0.5 - dOut) * clamp(0.5 + dIn);
        if (cov > 0) this.blend(px, py, cr, cg, cb, alpha * cov);
      }
    }
  }
}

// Summed-area table over an RGBA image for O(1) rectangular averages.
export class IntegralImage {
  readonly w: number;
  readonly h: number;
  private readonly r: Uint32Array;
  private readonly g: Uint32Array;
  private readonly b: Uint32Array;

  constructor(rgba: Uint8Array | Uint8ClampedArray, w: number, h: number) {
    this.w = w;
    this.h = h;
    const size = (w + 1) * (h + 1);
    this.r = new Uint32Array(size);
    this.g = new Uint32Array(size);
    this.b = new Uint32Array(size);
    for (let y = 0; y < h; y++) {
      let rowR = 0, rowG = 0, rowB = 0;
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        rowR += rgba[i];
        rowG += rgba[i + 1];
        rowB += rgba[i + 2];
        const o = (y + 1) * (w + 1) + (x + 1);
        this.r[o] = this.r[o - (w + 1)] + rowR;
        this.g[o] = this.g[o - (w + 1)] + rowG;
        this.b[o] = this.b[o - (w + 1)] + rowB;
      }
    }
  }

  mean(x0: number, y0: number, x1: number, y1: number): RGB {
    x0 = Math.max(0, Math.round(x0));
    y0 = Math.max(0, Math.round(y0));
    x1 = Math.min(this.w, Math.round(x1));
    y1 = Math.min(this.h, Math.round(y1));
    if (x1 <= x0 || y1 <= y0) return [0, 0, 0];
    const W = this.w + 1;
    const a = y0 * W + x0, b = y0 * W + x1, c = y1 * W + x0, d = y1 * W + x1;
    const area = (x1 - x0) * (y1 - y0);
    return [
      (this.r[d] - this.r[b] - this.r[c] + this.r[a]) / area,
      (this.g[d] - this.g[b] - this.g[c] + this.g[a]) / area,
      (this.b[d] - this.b[b] - this.b[c] + this.b[a]) / area,
    ];
  }
}
