// Builds the README portrait hero cover around source/portrait.png.
// Renders four plates: desktop/mobile × dark/light into assets/hero-portrait/.
// The portrait is embedded at 1:1 pixels and never filtered, recoloured,
// transformed or cropped. Needs Google Chrome (or CHROME_PATH).
// Usage: bun run scripts/build-hero-portrait.ts
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { measure, textPath, loadFonts } from "./lib/type.ts";

const here = import.meta.dir;
const fonts = loadFonts(join(here, "../fonts"));
const { serif, serifItalic, monoRegular, monoMedium } = fonts;

const portraitPath = join(here, "../source/portrait.png");
const portraitBytes = readFileSync(portraitPath);
const PW = portraitBytes.readUInt32BE(16);
const PH = portraitBytes.readUInt32BE(20);
if (PW !== 237 || PH !== 410) throw new Error(`unexpected portrait size ${PW}x${PH}`);

interface Theme {
  bg: string;
  panel: string;
  ink: string;
  muted: string;
  hairline: string;
  accent: string;
  glow: string;
  glowOpacity: number;
  dot: string;
}

const THEMES: Record<"dark" | "light", Theme> = {
  dark: {
    bg: "#0B0D10",
    panel: "#0E1217",
    ink: "#F3E9DA",
    muted: "#8C8579",
    hairline: "#2A2F36",
    accent: "#F2B24C",
    glow: "#F2B24C",
    glowOpacity: 0.16,
    dot: "#232930",
  },
  light: {
    bg: "#F2ECE1",
    panel: "#EDE5D8",
    ink: "#14110E",
    muted: "#7D7263",
    hairline: "#D5CAB6",
    accent: "#C8452C",
    glow: "#C8452C",
    glowOpacity: 0.1,
    dot: "#DDD2BF",
  },
};

const RAMP = ["#050505", "#1B1B1B", "#303030", "#484848", "#606060", "#797979", "#929292", "#AAAAAA", "#C2C2C2", "#DBDBDB", "#F7F7F7"];

function fit(font: any, text: string, target: number, maxWidth: number, tracking: number): number {
  const w = measure(font, text, target, tracking);
  return w > maxWidth ? target * (maxWidth / w) : target;
}

function textD(font: any, text: string, x: number, y: number, size: number, tracking: number, anchor: "start" | "middle" | "end" = "start"): { d: string; width: number } {
  const w = measure(font, text, size, tracking);
  const left = anchor === "middle" ? x - w / 2 : anchor === "end" ? x - w : x;
  const out = textPath(font, text, left, y, size, tracking);
  return { d: out.d, width: w };
}

function letters(font: any, text: string, x: number, y: number, size: number, tracking: number): Array<{ ch: string; d: string }> {
  let cx = x;
  const out: Array<{ ch: string; d: string }> = [];
  let prev: any = null;
  for (const ch of text) {
    const glyph = font.charToGlyph(ch);
    if (prev) cx += (font.getKerningValue(prev, glyph) / font.unitsPerEm) * size;
    out.push({ ch, d: glyph.getPath(cx, y, size).toPathData(2) });
    cx += ((glyph.advanceWidth ?? 0) / font.unitsPerEm) * size + tracking * size;
    prev = glyph;
  }
  return out;
}

function tickPath(x: number, y: number, s: number, L: number): string {
  return [
    `M${x} ${y + L} L${x} ${y} L${x + L} ${y}`,
    `M${x + s - L} ${y} L${x + s} ${y} L${x + s} ${y + L}`,
    `M${x + s} ${y + s - L} L${x + s} ${y + s} L${x + s - L} ${y + s}`,
    `M${x + L} ${y + s} L${x} ${y + s} L${x} ${y + s - L}`,
  ].join(" ");
}

function glowCircle(cx: number, cy: number, r: number, t: Theme): string {
  return `<radialGradient id="glow" cx="0.5" cy="0.5" r="0.5">
<stop offset="0" stop-color="${t.glow}" stop-opacity="${t.glowOpacity}"/>
<stop offset="0.55" stop-color="${t.glow}" stop-opacity="${t.glowOpacity * 0.35}"/>
<stop offset="1" stop-color="${t.glow}" stop-opacity="0"/>
</radialGradient>
<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#glow)"/>`;
}

function defs(t: Theme, glowId = "glow"): string {
  return `<defs>
<radialGradient id="${glowId}" cx="0.5" cy="0.5" r="0.5">
<stop offset="0" stop-color="${t.glow}" stop-opacity="${t.glowOpacity}"/>
<stop offset="0.55" stop-color="${t.glow}" stop-opacity="${t.glowOpacity * 0.35}"/>
<stop offset="1" stop-color="${t.glow}" stop-opacity="0"/>
</radialGradient>
<pattern id="dots" width="22" height="22" patternUnits="userSpaceOnUse">
<circle cx="1.2" cy="1.2" r="1.1" fill="${t.dot}"/>
</pattern>
</defs>`;
}

interface PortraitPos { x: number; y: number }

function portraitImage(p: PortraitPos): string {
  // 1:1 placement, no filter / opacity / transform / clip / blend.
  return `<image href="portrait.png" x="${p.x}" y="${p.y}" width="${PW}" height="${PH}"/>`;
}

function frame(t: Theme, p: PortraitPos, pad: number, radius: number, tickOut: number, tickLen: number): string {
  const fx = p.x - pad;
  const fy = p.y - pad;
  const fw = PW + pad * 2;
  const fh = PH + pad * 2;
  return `<rect x="${fx}" y="${fy}" width="${fw}" height="${fh}" rx="${radius}" fill="${t.panel}"/>
<rect x="${fx}" y="${fy}" width="${fw}" height="${fh}" rx="${radius}" fill="none" stroke="${t.hairline}" stroke-width="1.25"/>
<path d="${tickPath(fx - tickOut, fy - tickOut, fw + tickOut * 2, tickLen)}" fill="none" stroke="${t.accent}" stroke-width="1.5" opacity="0.85"/>`;
}

// ---------------------------------------------------------------------------
// Desktop cover — 880 × 600 (renders 1:1 in the GitHub README column)
// ---------------------------------------------------------------------------
function desktop(key: "dark" | "light"): string {
  const t = THEMES[key];
  const W = 880;
  const H = 600;
  const M = 56; // outer margin
  const R = W - M; // right edge 824
  const colX = M;
  const colMaxW = 470;

  // Portrait plate on the right, vertically anchored with its own caption.
  const pad = 10;
  const frameRight = R;
  const portraitX = frameRight - pad - PW;
  const portraitY = 94;
  const pp: PortraitPos = { x: portraitX, y: portraitY };
  const pcx = portraitX + PW / 2;
  const frameBottom = portraitY + PH + pad;
  const captionY = frameBottom + 34;

  // Wordmark fitted to the left column.
  const tracking = -0.005;
  const nameSize = fit(serif, "SHAHID", 176, colMaxW, tracking);
  const nameBaseline = 252;
  const letterList = letters(serif, "SHAHID", colX, nameBaseline, nameSize, tracking);
  const nameWidth = measure(serif, "SHAHID", nameSize, tracking);
  const nameSvg = letterList
    .map((l, i) => `<path d="${l.d}" fill="${i === 4 ? t.accent : t.ink}"/>`)
    .join("");

  const ruleY = 286;
  const roleY = 326;
  const roleSize = 13;
  const roleTracking = 0.16;
  const role = textD(monoMedium, "DEVELOPER · CREATIVE TECHNOLOGIST · BUILDER", colX + 25, roleY, roleSize, roleTracking);
  const tagSize = fit(serifItalic, "Software with a point of view.", 42, colMaxW, 0.005);
  const tagline = textD(serifItalic, "Software with a point of view.", colX, 386, tagSize, 0.005);
  const stmt1 = textD(monoRegular, "I BUILD SOFTWARE END TO END —", colX, 432, 11, 0.13);
  const stmt2 = textD(monoRegular, "AND CARE HOW IT FEELS IN THE HAND.", colX, 452, 11, 0.13);

  const topLeft = textD(monoMedium, "PORTFOLIO — N° 01 / 2026", M, 49, 12, 0.14);
  const topRight = textD(monoMedium, "BUILDING IN PUBLIC — EST. 2025", R, 49, 12, 0.14, "end");
  const caption = textD(monoRegular, "FIG. 01 — SELF, IN SQUARES", pcx, captionY, 10.5, 0.16, "middle");

  // Eleven-step monochrome ramp, echoing the portrait's values.
  const sw = 10;
  const gap = 3;
  const rampY = 539;
  const rampX = colX;
  const rampSvg = RAMP.map((c, i) => `<rect x="${rampX + i * (sw + gap)}" y="${rampY}" width="${sw}" height="${sw}" rx="1" fill="${c}" stroke="${t.hairline}" stroke-width="1"/>`).join("");
  const rampLabel = textD(monoRegular, "MONOCHROME — ELEVEN STEPS, BLACK TO WHITE", rampX + RAMP.length * (sw + gap) + 12, rampY + 9, 10, 0.12);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
${defs(t)}
<rect width="${W}" height="${H}" fill="${t.bg}"/>
<rect width="${W}" height="${H}" fill="url(#dots)" opacity="0.5"/>
<circle cx="${pcx}" cy="${portraitY + PH / 2}" r="235" fill="url(#glow)"/>

<!-- frame rules -->
<line x1="${M}" y1="26" x2="${R}" y2="26" stroke="${t.hairline}" stroke-width="1"/>
<line x1="${M}" y1="574" x2="${R}" y2="574" stroke="${t.hairline}" stroke-width="1"/>

<!-- top labels -->
<path d="${topLeft.d}" fill="${t.muted}"/>
<path d="${topRight.d}" fill="${t.muted}"/>

<!-- wordmark -->
${nameSvg}

<!-- under-name rule -->
<line x1="${colX}" y1="${ruleY}" x2="${colX + nameWidth}" y2="${ruleY}" stroke="${t.hairline}" stroke-width="1"/>

<!-- role + tagline + statement -->
<rect x="${colX}" y="${roleY - 10}" width="10" height="10" rx="1.5" fill="${t.accent}"/>
<path d="${role.d}" fill="${t.ink}" opacity="0.94"/>
<path d="${tagline.d}" fill="${t.muted}"/>
<path d="${stmt1.d}" fill="${t.muted}" opacity="0.9"/>
<path d="${stmt2.d}" fill="${t.muted}" opacity="0.9"/>

<!-- portrait plate -->
${frame(t, pp, pad, 4, 6, 12)}
${portraitImage(pp)}
<path d="${caption.d}" fill="${t.muted}"/>

<!-- ramp -->
${rampSvg}
<path d="${rampLabel.d}" fill="${t.muted}"/>
</svg>`;
}

// ---------------------------------------------------------------------------
// Mobile cover — 341 × 708 (scales to the mobile README column; portrait 1:1)
// ---------------------------------------------------------------------------
function mobile(key: "dark" | "light"): string {
  const t = THEMES[key];
  const W = 341;
  const H = 708;
  const M = 20;
  const R = W - M;
  const cx = W / 2;

  const pad = 8;
  const portraitX = Math.round(cx - PW / 2);
  const portraitY = 70;
  const pp: PortraitPos = { x: portraitX, y: portraitY };
  const frameBottom = portraitY + PH + pad;
  const captionY = frameBottom + 24;

  const nameTracking = -0.005;
  const nameSize = fit(serif, "SHAHID", 104, W - M * 2, nameTracking);
  const nameBaseline = 600;
  const letterList = letters(serif, "SHAHID", cx - measure(serif, "SHAHID", nameSize, nameTracking) / 2, nameBaseline, nameSize, nameTracking);
  const nameSvg = letterList.map((l, i) => `<path d="${l.d}" fill="${i === 4 ? t.accent : t.ink}"/>`).join("");
  const ruleY = 619;

  const roleSize = 9;
  const roleTracking = 0.11;
  const roleText = "DEVELOPER · CREATIVE TECHNOLOGIST · BUILDER";
  const roleW = measure(monoMedium, roleText, roleSize, roleTracking);
  const groupW = 8 + 9 + roleW;
  const groupX = cx - groupW / 2;
  const roleY = 642;
  const role = textD(monoMedium, roleText, groupX + 8 + 9, roleY, roleSize, roleTracking);

  const tagSize = fit(serifItalic, "Software with a point of view.", 24, W - M * 2, 0.005);
  const tagline = textD(serifItalic, "Software with a point of view.", cx, 676, tagSize, 0.005, "middle");

  const labelSize = 9.2;
  const labelTracking = 0.13;
  const topLeftText = "PORTFOLIO — N° 01 / 2026";
  const topRightText = "EST. 2025";
  const leftW = measure(monoMedium, topLeftText, labelSize, labelTracking);
  const rightW = measure(monoMedium, topRightText, labelSize, labelTracking);
  const topLeft = textD(monoMedium, topLeftText, M, 35, labelSize, labelTracking);
  const topRight = textD(monoMedium, topRightText, R, 35, labelSize, labelTracking, "end");
  const caption = textD(monoRegular, "FIG. 01 — SELF, IN SQUARES", cx, captionY, 9.5, 0.14, "middle");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
${defs(t)}
<rect width="${W}" height="${H}" fill="${t.bg}"/>
<rect width="${W}" height="${H}" fill="url(#dots)" opacity="0.5"/>
<circle cx="${cx}" cy="${portraitY + PH / 2}" r="190" fill="url(#glow)"/>

<line x1="${M}" y1="16" x2="${R}" y2="16" stroke="${t.hairline}" stroke-width="1"/>
<line x1="${M}" y1="692" x2="${R}" y2="692" stroke="${t.hairline}" stroke-width="1"/>

<path d="${topLeft.d}" fill="${t.muted}"/>
<path d="${topRight.d}" fill="${t.muted}"/>

${frame(t, pp, pad, 4, 6, 11)}
${portraitImage(pp)}
<path d="${caption.d}" fill="${t.muted}"/>

${nameSvg}
<line x1="${M}" y1="${ruleY}" x2="${R}" y2="${ruleY}" stroke="${t.hairline}" stroke-width="1"/>

<rect x="${groupX}" y="${roleY - 7.5}" width="8" height="8" rx="1.2" fill="${t.accent}"/>
<path d="${role.d}" fill="${t.ink}" opacity="0.94"/>
<path d="${tagline.d}" fill="${t.muted}"/>
</svg>`;
}

const variants: Array<{ name: string; w: number; h: number; svg: string }> = [
  { name: "hero-desktop-dark", w: 880, h: 600, svg: desktop("dark") },
  { name: "hero-desktop-light", w: 880, h: 600, svg: desktop("light") },
  { name: "hero-mobile-dark", w: 341, h: 708, svg: mobile("dark") },
  { name: "hero-mobile-light", w: 341, h: 708, svg: mobile("light") },
];

const sourceDir = join(here, "../source");
const outDir = join(here, "../assets/hero-portrait");
mkdirSync(outDir, { recursive: true });
const chromeCandidates = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean) as string[];
const chrome = chromeCandidates.find((p) => existsSync(p));
if (!chrome) throw new Error("Chrome not found. Set CHROME_PATH.");
const work = join(tmpdir(), "hp-render");
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
const baseHref = `file:///${sourceDir.split("\\").join("/")}/`;

for (const v of variants) {
  const htmlPath = join(work, `${v.name}.html`);
  const pngPath = join(work, `${v.name}.png`);
  const profile = join(work, `profile-${v.name}`);
  writeFileSync(
    htmlPath,
    `<!doctype html><html><head><meta charset="utf-8"><base href="${baseHref}">
<style>html,body{margin:0;padding:0;background:${THEMES[v.name.includes("dark") ? "dark" : "light"].bg}}svg{display:block}</style>
</head><body>${v.svg}</body></html>`,
  );
  const res = spawnSync(
    chrome,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--hide-scrollbars",
      "--force-device-scale-factor=1",
      `--window-size=${v.w},${v.h}`,
      `--user-data-dir=${profile}`,
      `--screenshot=${pngPath.split("\\").join("/")}`,
      `file:///${htmlPath.split("\\").join("/")}`,
    ],
    { encoding: "utf8" },
  );
  if (res.status !== 0 || !existsSync(pngPath)) throw new Error(`render failed: ${v.name}\n${res.stderr}`);
  writeFileSync(join(outDir, `${v.name}.png`), readFileSync(pngPath));
  console.log(`wrote assets/hero-portrait/${v.name}.png (${v.w}x${v.h})`);
}
rmSync(work, { recursive: true, force: true });
