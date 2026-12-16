// Small GIF89a encoder tuned for the portrait pipeline:
// global palette (seeded with our designed colours + median-cut photo colours),
// delta frames (unchanged pixels become transparent), duplicate-frame merging,
// and a standard variable-width LZW codec.
import { type RGB, clamp, oklabDistance, rgbToOklab } from "./color.ts";

export interface GifFrameInput {
  rgba: Uint8Array;
  delayCs: number;
}

class ByteBuffer {
  private buf = new Uint8Array(1 << 16);
  private len = 0;
  private ensure(n: number) {
    if (this.len + n <= this.buf.length) return;
    let cap = this.buf.length * 2;
    while (cap < this.len + n) cap *= 2;
    const next = new Uint8Array(cap);
    next.set(this.buf.subarray(0, this.len));
    this.buf = next;
  }
  byte(b: number) {
    this.ensure(1);
    this.buf[this.len++] = b & 0xff;
  }
  u16(v: number) {
    this.byte(v & 0xff);
    this.byte((v >> 8) & 0xff);
  }
  bytes(arr: Uint8Array) {
    this.ensure(arr.length);
    this.buf.set(arr, this.len);
    this.len += arr.length;
  }
  ascii(s: string) {
    for (let i = 0; i < s.length; i++) this.byte(s.charCodeAt(i));
  }
  result(): Uint8Array {
    return this.buf.slice(0, this.len);
  }
}

class BitWriter {
  private out: number[] = [];
  private cur = 0;
  private nbits = 0;
  write(code: number, size: number) {
    this.cur |= code << this.nbits;
    this.nbits += size;
    while (this.nbits >= 8) {
      this.out.push(this.cur & 0xff);
      this.cur >>>= 8;
      this.nbits -= 8;
    }
  }
  finish(): number[] {
    if (this.nbits > 0) {
      this.out.push(this.cur & 0xff);
      this.nbits = 0;
      this.cur = 0;
    }
    return this.out;
  }
}

function lzwCompress(indices: Uint8Array, minCodeSize: number): Uint8Array {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  const writer = new BitWriter();
  let codeSize = minCodeSize + 1;
  let next = eoiCode + 1;
  let dict = new Map<number, number>();

  writer.write(clearCode, codeSize);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const found = dict.get(key);
    if (found !== undefined) {
      prefix = found;
      continue;
    }
    writer.write(prefix, codeSize);
    if (next < 4096) {
      dict.set(key, next++);
      if (next > (1 << codeSize) && codeSize < 12) codeSize++;
    } else {
      writer.write(clearCode, codeSize);
      dict = new Map();
      next = eoiCode + 1;
      codeSize = minCodeSize + 1;
    }
    prefix = k;
  }
  writer.write(prefix, codeSize);
  writer.write(eoiCode, codeSize);
  return Uint8Array.from(writer.finish());
}

interface Box {
  bins: number[]; // indices into the non-empty bin list
}

interface PaletteOptions {
  seeds: RGB[];
  maxColors: number; // includes the transparent slot
  bits: number; // log2(palette size), e.g. 6 => 64 entries
  sampleStride?: number;
}

class Palette {
  // Index 0 is the transparent slot; colours[i] is GIF palette index i.
  readonly colors: RGB[] = [[0, 0, 0]];
  private exact = new Map<number, number>();
  private cache = new Int16Array(1 << 18).fill(-1);
  readonly bits: number;
  readonly tableSize: number;

  constructor(options: PaletteOptions, frames: GifFrameInput[], width: number, height: number) {
    this.bits = options.bits;
    this.tableSize = 1 << options.bits;
    const usable = this.tableSize - 1; // highest valid colour index
    const add = (c: RGB) => {
      if (this.colors.length > usable) return;
      const rounded: RGB = [Math.round(clamp(c[0], 0, 255)), Math.round(clamp(c[1], 0, 255)), Math.round(clamp(c[2], 0, 255))];
      const key = (rounded[0] << 16) | (rounded[1] << 8) | rounded[2];
      if (this.exact.has(key)) return;
      const idx = this.colors.length;
      this.colors.push(rounded);
      this.exact.set(key, idx);
    };
    for (const s of options.seeds) add(s);

    // Histogram of sampled frame pixels (5 bits per channel).
    const sums = new Float64Array(32768 * 4);
    const stride = options.sampleStride ?? 2;
    for (const f of frames) {
      const d = f.rgba;
      for (let p = 0; p < width * height; p += stride) {
        const i = p * 4;
        if (d[i + 3] < 128) continue;
        const r = d[i], g = d[i + 1], b = d[i + 2];
        const bin = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
        const o = bin * 4;
        sums[o] += r;
        sums[o + 1] += g;
        sums[o + 2] += b;
        sums[o + 3] += 1;
      }
    }
    const entries: Array<{ c: RGB; n: number }> = [];
    for (let bin = 0; bin < 32768; bin++) {
      const n = sums[bin * 4 + 3];
      if (n > 0) {
        entries.push({ c: [sums[bin * 4] / n, sums[bin * 4 + 1] / n, sums[bin * 4 + 2] / n], n });
      }
    }
    const remaining = usable - this.colors.length;
    if (remaining > 0 && entries.length > 0) {
      const boxes: Box[] = [{ bins: entries.map((_, i) => i) }];
      const stats = (box: Box) => {
        let rMin = 255, rMax = 0, gMin = 255, gMax = 0, bMin = 255, bMax = 0, count = 0;
        for (const i of box.bins) {
          const c = entries[i].c;
          if (c[0] < rMin) rMin = c[0];
          if (c[0] > rMax) rMax = c[0];
          if (c[1] < gMin) gMin = c[1];
          if (c[1] > gMax) gMax = c[1];
          if (c[2] < bMin) bMin = c[2];
          if (c[2] > bMax) bMax = c[2];
          count += entries[i].n;
        }
        return { rRange: rMax - rMin, gRange: gMax - gMin, bRange: bMax - bMin, count };
      };
      const splitBox = (box: Box): [Box, Box] | null => {
        if (box.bins.length < 2) return null;
        const st = stats(box);
        const range = Math.max(st.rRange, st.gRange, st.bRange);
        const axis = range === st.rRange ? 0 : range === st.gRange ? 1 : 2;
        const sorted = [...box.bins].sort((a, b) => entries[a].c[axis] - entries[b].c[axis]);
        let half = st.count / 2;
        let acc = 0;
        let cut = 1;
        for (let i = 0; i < sorted.length - 1; i++) {
          acc += entries[sorted[i]].n;
          if (acc >= half) {
            cut = i + 1;
            break;
          }
          cut = i + 2;
        }
        cut = Math.max(1, Math.min(sorted.length - 1, cut));
        return [{ bins: sorted.slice(0, cut) }, { bins: sorted.slice(cut) }];
      };
      while (boxes.length < remaining) {
        let bestIdx = -1;
        let bestScore = -1;
        for (let i = 0; i < boxes.length; i++) {
          const st = stats(boxes[i]);
          const score = st.count * (st.rRange + st.gRange + st.bRange);
          if (boxes[i].bins.length > 1 && score > bestScore) {
            bestScore = score;
            bestIdx = i;
          }
        }
        if (bestIdx < 0) break;
        const split = splitBox(boxes[bestIdx]);
        if (!split) break;
        boxes.splice(bestIdx, 1, split[0], split[1]);
      }
      for (const box of boxes) {
        let r = 0, g = 0, b = 0, n = 0;
        for (const i of box.bins) {
          const e = entries[i];
          r += e.c[0] * e.n;
          g += e.c[1] * e.n;
          b += e.c[2] * e.n;
          n += e.n;
        }
        const col: RGB = [r / n, g / n, b / n];
        // Skip extra colours that duplicate a designed colour.
        let near = false;
        for (let k = 1; k < this.colors.length; k++) {
          if (oklabDistance(col, this.colors[k]) < 0.0025) {
            near = true;
            break;
          }
        }
        if (!near) add(col);
      }
    }
    // Pad to the power-of-two table size.
    while (this.colors.length < this.tableSize) this.colors.push(this.colors[this.colors.length - 1] ?? [0, 0, 0]);
  }

  // Map an RGB colour to a non-zero GIF palette index.
  index(r: number, g: number, b: number): number {
    const key = (r << 16) | (g << 8) | b;
    const ex = this.exact.get(key);
    if (ex !== undefined) return ex;
    const ck = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    const cached = this.cache[ck];
    if (cached >= 0) return cached;
    const q: RGB = [(r & 0xfc) | 2, (g & 0xfc) | 2, (b & 0xfc) | 2];
    const lo = rgbToOklab(q);
    let best = 1;
    let bestD = Infinity;
    for (let k = 1; k < this.colors.length; k++) {
      const cl = rgbToOklab(this.colors[k]);
      const dl = lo[0] - cl[0], da = lo[1] - cl[1], db = lo[2] - cl[2];
      const d = dl * dl * 1.2 + da * da + db * db;
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    }
    this.cache[ck] = best;
    return best;
  }
}

export function encodeGif(
  width: number,
  height: number,
  frames: GifFrameInput[],
  options: PaletteOptions,
): { gif: Uint8Array; paletteSize: number } {
  if (frames.length === 0) throw new Error("no frames");
  const palette = new Palette(options, frames, width, height);
  const nPixels = width * height;
  const prevIdx = new Uint8Array(nPixels); // mapped indices of the previous frame
  const curIdx = new Uint8Array(nPixels);
  const delta = new Uint8Array(nPixels);
  const out = new ByteBuffer();

  // Header + logical screen descriptor.
  out.ascii("GIF89a");
  out.u16(width);
  out.u16(height);
  out.byte(0xf0 | (options.bits - 1)); // GCT present, 8-bit colour resolution, size 2^bits
  out.byte(0); // background colour index
  out.byte(0); // pixel aspect ratio
  for (let i = 0; i < palette.tableSize; i++) {
    const c = palette.colors[i] ?? [0, 0, 0];
    out.byte(Math.round(c[0]));
    out.byte(Math.round(c[1]));
    out.byte(Math.round(c[2]));
  }
  // Netscape looping extension.
  out.byte(0x21);
  out.byte(0xff);
  out.byte(0x0b);
  out.ascii("NETSCAPE2.0");
  out.byte(0x03);
  out.byte(0x01);
  out.u16(0); // loop forever
  out.byte(0x00);

  // Build frame records (merging identical frames).
  interface Record { x: number; y: number; w: number; h: number; data: Uint8Array; delay: number; }
  const records: Record[] = [];
  let first = true;
  for (let fi = 0; fi < frames.length; fi++) {
    const d = frames[fi].rgba;
    for (let p = 0; p < nPixels; p++) {
      const i = p * 4;
      if (d[i + 3] < 128) {
        curIdx[p] = 0;
        delta[p] = 0;
        continue;
      }
      const idx = palette.index(d[i], d[i + 1], d[i + 2]);
      curIdx[p] = idx;
      delta[p] = !first && idx === prevIdx[p] ? 0 : idx;
    }
    // Bounding box of changed (non-transparent) pixels.
    let minX = width, minY = height, maxX = -1, maxY = -1;
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        if (delta[row + x] !== 0) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) {
      // Identical to the previous frame: extend its delay.
      if (records.length > 0) records[records.length - 1].delay += frames[fi].delayCs;
      continue;
    }
    const w = maxX - minX + 1;
    const h = maxY - minY + 1;
    const data = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const src = (minY + y) * width + minX;
      data.set(delta.subarray(src, src + w), y * w);
    }
    records.push({ x: minX, y: minY, w, h, data, delay: frames[fi].delayCs });
    prevIdx.set(curIdx);
    first = false;
  }

  const minCodeSize = Math.max(2, options.bits);
  for (const rec of records) {
    // Graphic control extension: disposal=1 (keep), transparency on, index 0.
    out.byte(0x21);
    out.byte(0xf9);
    out.byte(0x04);
    out.byte((1 << 2) | 1);
    out.u16(Math.max(1, Math.round(rec.delay)));
    out.byte(0);
    out.byte(0);
    // Image descriptor.
    out.byte(0x2c);
    out.u16(rec.x);
    out.u16(rec.y);
    out.u16(rec.w);
    out.u16(rec.h);
    out.byte(0);
    // LZW data in sub-blocks.
    const lzw = lzwCompress(rec.data, minCodeSize);
    out.byte(minCodeSize);
    for (let i = 0; i < lzw.length; i += 255) {
      const chunk = lzw.subarray(i, Math.min(i + 255, lzw.length));
      out.byte(chunk.length);
      out.bytes(chunk);
    }
    out.byte(0);
  }
  out.byte(0x3b);
  return { gif: out.result(), paletteSize: palette.colors.length + 1 };
}
