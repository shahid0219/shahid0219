// Validates the profile repository before publishing:
//  - every relative image / link in README.md exists
//  - SVGs are well-formed XML, self-contained and script-free
//  - PNG hero plates exist with the expected sizes and the exact source portrait is present
//  - GIFs are animated, 640 x 640, loop forever and stay under the size budget
//  - external links answer with a success status
// Usage: bun run scripts/validate-assets.ts [--skip-links]
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, dirname, resolve } from "node:path";

const root = join(import.meta.dir, "..");
const readmePath = join(root, "README.md");
const readme = readFileSync(readmePath, "utf8");
const errors: string[] = [];
const warnings: string[] = [];
const ok: string[] = [];

// ---------- 1. README relative references -----------------------------------
const refs = new Set<string>();
for (const m of readme.matchAll(/(?:src|srcset|href)="([^"]+)"/g)) refs.add(m[1]);
for (const m of readme.matchAll(/\]\(([^)]+)\)/g)) refs.add(m[1]);
for (const ref of refs) {
  if (/^(https?:|mailto:|#)/.test(ref)) continue;
  const clean = ref.split("#")[0];
  if (!clean) continue;
  const target = resolve(root, clean);
  if (!existsSync(target)) errors.push(`README reference missing: ${ref}`);
  else ok.push(`ref ok: ${ref}`);
}

// ---------- 2. README GitHub-safety checks ----------------------------------
for (const bad of ["<script", "<style", "<iframe", "onerror=", "onclick=", "javascript:"]) {
  if (readme.toLowerCase().includes(bad)) errors.push(`README contains unsupported construct: ${bad}`);
}
if (/style="/i.test(readme)) warnings.push("README contains inline style attributes (GitHub strips them)");

// ---------- 3. SVG validation ------------------------------------------------
function checkXml(src: string, name: string): void {
  const stack: string[] = [];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<!DOCTYPE[^>]*>|<\/?([A-Za-z_][\w:.-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const between = src.slice(last, m.index);
    if (between.includes("<") && !/^[^<]*$/.test(between)) {
      // stray '<' outside of a tag
      errors.push(`${name}: stray '<' at offset ${last + between.indexOf("<")}`);
      return;
    }
    last = re.lastIndex;
    if (!m[1]) continue; // comment / PI / CDATA / doctype
    const tag = m[1];
    const closing = m[0].startsWith("</");
    const selfClosing = m[3] === "/";
    if (closing) {
      const top = stack.pop();
      if (top !== tag) {
        errors.push(`${name}: mismatched closing tag </${tag}> (expected </${top}>)`);
        return;
      }
    } else if (!selfClosing) {
      stack.push(tag);
    }
    // attribute syntax check
    const attrs = m[2].trim();
    if (attrs.length > 0) {
      const attrRe = /\s*([A-Za-z_:][\w:.-]*)\s*=\s*("[^"]*"|'[^']*')/y;
      let pos = 0;
      while (pos < attrs.length) {
        attrRe.lastIndex = pos;
        const am = attrRe.exec(attrs);
        if (!am) {
          errors.push(`${name}: malformed attributes near <${tag}>: ${attrs.slice(pos, pos + 40)}`);
          return;
        }
        pos = attrRe.lastIndex;
      }
    }
  }
  if (stack.length) errors.push(`${name}: unclosed tags: ${stack.join(", ")}`);
}

const svgFiles = [
  "assets/hero-dark.svg",
  "assets/hero-light.svg",
  "assets/activity/activity-dark.svg",
  "assets/activity/activity-light.svg",
];
for (const rel of svgFiles) {
  const p = join(root, rel);
  if (!existsSync(p)) {
    errors.push(`missing SVG: ${rel}`);
    continue;
  }
  const src = readFileSync(p, "utf8");
  checkXml(src, rel);
  if (!/^<svg[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/.test(src)) errors.push(`${rel}: missing SVG namespace`);
  if (/<script/i.test(src)) errors.push(`${rel}: contains a script element`);
  if (/<foreignObject/i.test(src)) errors.push(`${rel}: contains foreignObject`);
  if (/<image\b/i.test(src)) errors.push(`${rel}: contains a raster <image> reference`);
  if (/href="(?!#)/i.test(src)) errors.push(`${rel}: contains an external href`);
  if (/url\((?!#)/i.test(src)) errors.push(`${rel}: contains an external url()`);
  if (!/<title/.test(src)) warnings.push(`${rel}: no <title>`);
  const kb = statSync(p).size / 1024;
  if (kb > 400) warnings.push(`${rel}: large (${kb.toFixed(0)} KB)`);
  ok.push(`svg ok: ${rel} (${kb.toFixed(0)} KB)`);
}

// ---------- 4. Portrait hero plates -----------------------------------------
function pngSize(b: Uint8Array): { w: number; h: number } | null {
  if (b.length < 24) return null;
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (!sig.every((v, i) => b[i] === v)) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { w: dv.getUint32(16), h: dv.getUint32(20) };
}
const heroPlates: Array<[string, number, number]> = [
  ["assets/hero-portrait/hero-desktop-dark.png", 880, 600],
  ["assets/hero-portrait/hero-desktop-light.png", 880, 600],
  ["assets/hero-portrait/hero-mobile-dark.png", 341, 708],
  ["assets/hero-portrait/hero-mobile-light.png", 341, 708],
];
for (const [rel, w, h] of heroPlates) {
  const p = join(root, rel);
  if (!existsSync(p)) {
    errors.push(`missing hero plate: ${rel}`);
    continue;
  }
  const b = new Uint8Array(readFileSync(p));
  const size = pngSize(b);
  if (!size) {
    errors.push(`${rel}: not a PNG`);
    continue;
  }
  if (size.w !== w || size.h !== h) errors.push(`${rel}: unexpected size ${size.w}x${size.h} (expected ${w}x${h})`);
  const kb = b.length / 1024;
  if (kb > 400) warnings.push(`${rel}: large (${kb.toFixed(0)} KB)`);
  ok.push(`hero plate ok: ${rel} (${size.w}x${size.h}, ${kb.toFixed(0)} KB)`);
}
const portraitSrc = join(root, "source/portrait.png");
if (!existsSync(portraitSrc)) errors.push("missing source portrait: source/portrait.png");
else {
  const b = new Uint8Array(readFileSync(portraitSrc));
  const size = pngSize(b);
  if (!size || size.w !== 237 || size.h !== 410) errors.push(`source/portrait.png: unexpected size ${size ? `${size.w}x${size.h}` : "invalid"}`);
  else ok.push(`source portrait ok: source/portrait.png (${size.w}x${size.h}, ${(b.length / 1024).toFixed(0)} KB)`);
}

// ---------- 5. GIF validation -------------------------------------------------
function u16(b: Uint8Array, o: number) { return b[o] | (b[o + 1] << 8); }
for (const rel of ["assets/portrait/portrait-dark.gif", "assets/portrait/portrait-light.gif"]) {
  const p = join(root, rel);
  if (!existsSync(p)) {
    errors.push(`missing GIF: ${rel}`);
    continue;
  }
  const b = new Uint8Array(readFileSync(p));
  const sig = String.fromCharCode(...b.subarray(0, 6));
  if (sig !== "GIF89a") errors.push(`${rel}: not GIF89a (${sig})`);
  const w = u16(b, 6), h = u16(b, 8);
  if (w !== 640 || h !== 640) errors.push(`${rel}: unexpected size ${w}x${h}`);
  const hasLoop = Buffer.from(b).includes(Buffer.from("NETSCAPE2.0"));
  if (!hasLoop) errors.push(`${rel}: no loop extension`);
  // Count graphic control extensions as a proxy for frame count.
  let frames = 0;
  for (let i = 0; i < b.length - 1; i++) if (b[i] === 0x21 && b[i + 1] === 0xf9) frames++;
  if (frames < 60) errors.push(`${rel}: only ${frames} frames`);
  const kb = b.length / 1024;
  if (kb > 2900) errors.push(`${rel}: ${kb.toFixed(0)} KB exceeds the 2.9 MB budget`);
  ok.push(`gif ok: ${rel} (${w}x${h}, ${frames} frames, ${kb.toFixed(0)} KB)`);
}
for (const rel of ["assets/portrait/portrait-dark.png", "assets/portrait/portrait-light.png"]) {
  if (!existsSync(join(root, rel))) errors.push(`missing poster: ${rel}`);
  else ok.push(`poster ok: ${rel} (${(statSync(join(root, rel)).size / 1024).toFixed(0)} KB)`);
}

// ---------- 6. External links -------------------------------------------------
const skipLinks = process.argv.includes("--skip-links");
if (!skipLinks) {
  const urls = new Set<string>();
  for (const ref of refs) if (/^https?:/.test(ref)) urls.add(ref);
  for (const url of urls) {
    try {
      let res = await fetch(url, { method: "HEAD", redirect: "follow", headers: { "User-Agent": "Mozilla/5.0" } });
      if (res.status === 405 || res.status === 403) res = await fetch(url, { redirect: "follow", headers: { "User-Agent": "Mozilla/5.0" } });
      if (res.status >= 400) errors.push(`link ${url} -> HTTP ${res.status}`);
      else ok.push(`link ok: ${url} (${res.status})`);
    } catch (err) {
      errors.push(`link ${url} -> ${(err as Error).message}`);
    }
  }
}

console.log(ok.join("\n"));
if (warnings.length) console.log("\nWARNINGS:\n" + warnings.map((w) => " - " + w).join("\n"));
if (errors.length) {
  console.error("\nERRORS:\n" + errors.map((e) => " - " + e).join("\n"));
  process.exit(1);
}
console.log(`\nAll checks passed (${ok.length} ok, ${warnings.length} warnings).`);
