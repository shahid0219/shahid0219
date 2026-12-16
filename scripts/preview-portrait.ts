// Quick visual check of the static pixel-art portrait for both themes.
// Usage: bun run scripts/preview-portrait.ts [outDir]
import { join } from "node:path";
import { mkdirSync } from "node:fs";
import { Canvas } from "./lib/draw.ts";
import { encodePNG } from "./lib/png.ts";
import {
  SIZE, OFF, PITCH, CELL, RADIUS_CELL, CARD_RADIUS, THEMES, buildPortrait, N,
  STRIP_Y, STRIP_CELL, STRIP_RADIUS, STRIP_ROWS, type Theme,
} from "./lib/portrait.ts";

const outDir = process.argv[2] ?? "/tmp/portrait-preview";
mkdirSync(outDir, { recursive: true });

for (const mode of ["ramp", "color"] as const) {
  for (const key of ["dark", "light"] as const) {
    const theme: Theme = THEMES[key];
    const data = buildPortrait(theme, mode);

    const c = new Canvas(SIZE, SIZE);
    c.clear(theme.bg);
    for (const cell of data.cells) {
      c.fillRoundRect(OFF + cell.c * PITCH, OFF + cell.r * PITCH, CELL, CELL, RADIUS_CELL, cell.pixel);
    }
    c.strokeRoundRect(0.75, 0.75, SIZE - 1.5, SIZE - 1.5, CARD_RADIUS - 0.75, 1.5, theme.border);
    c.applyRoundMask(CARD_RADIUS);
    await Bun.write(join(outDir, `portrait-${mode}-${key}.png`), encodePNG(SIZE, SIZE, c.data));
    console.log("wrote", mode, key);
  }
}

// Contribution strip previews (dark)
{
  const theme = THEMES.dark;
  const data = buildPortrait(theme, "ramp");
  const s = new Canvas(SIZE, SIZE);
  s.clear(theme.bg);
  for (const cell of data.cells) {
    if (cell.r !== Math.floor((cell.band + 0.5) * (N / STRIP_ROWS))) continue;
    s.fillRoundRect(OFF + cell.c * PITCH + 1, STRIP_Y + cell.band * PITCH + 1, STRIP_CELL, STRIP_CELL, STRIP_RADIUS, theme.greens[cell.level]);
  }
  s.strokeRoundRect(0.75, 0.75, SIZE - 1.5, SIZE - 1.5, CARD_RADIUS - 0.75, 1.5, theme.border);
  s.applyRoundMask(CARD_RADIUS);
  await Bun.write(join(outDir, "strip-dark.png"), encodePNG(SIZE, SIZE, s.data));
}
