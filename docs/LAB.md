# The identity system — how it is built

Everything visible in this repository is generated from source in `scripts/`. No design tool, stock asset or third-party widget is involved.

## Design language

| Token | Dark theme | Light theme |
| --- | --- | --- |
| Canvas | Ink `#0B0D10` | Warm paper `#F2ECE1` |
| Ink | Paper `#F3E9DA` | Ink `#14110E` |
| Accent | Amber `#F2B24C` | Vermilion `#C8452C` |
| Hairline | `#2A2F36` | `#D5CAB6` |
| Portrait treatment | Ember duotone ramp (11 stops) | Full-colour risograph palette |
| Contribution greens | GitHub dark scale | GitHub light scale, paper-tinted empty cells |

- **Display type:** Instrument Serif (Regular + Italic), converted to outlines so the artwork renders identically on every device.
- **Annotation type:** DM Mono (Regular + Medium), also outlined, used for labels, captions and the contribution legend.
- **Both fonts are open source (SIL OFL 1.1).** Licence texts live in `fonts/`.
- **Theme switching:** every image is shipped twice (light + dark) and selected in the README with `<picture>` and `prefers-color-scheme`, which GitHub supports natively.

## 1. Animated pixel portrait — `scripts/build-portrait.ts`

Source: `source/photos/portrait-01.jpg`, cropped to 264 × 264 at `(104, 88)` and resampled to 640 × 640.

| Stage | Time | What happens |
| --- | --- | --- |
| Photograph | 0.00 – 1.05 s | Original photo; a warm scanning line passes over it |
| Mosaic | 1.05 – 1.65 s | Block size grows from 1 px to 16 px (40 × 40 cells) |
| Break apart | 1.65 – 2.25 s | Blocks contract into 13 px squares with 2 px gaps |
| Fold | 2.45 – 3.80 s | 1,600 squares fly into a 40 × 7 contribution graph; each column's brightness sets its green level |
| Settle | 3.80 – 4.95 s | Landing pulse, legend (`LESS ▪▪▪▪▪ MORE`) fades in |
| Illuminate | 4.95 – 6.67 s | Each week-column unfolds into 40 rows; cells flash and settle into their portrait colour |
| Hold | 6.67 – 9.45 s | Finished portrait with one slow specular sweep |
| Return | 9.45 – 11.10 s | Squares close back into photo blocks and resolve into the photograph |
| Loop | 11.40 s | Frame 0 again — seamless |

**Palette mapping.** Each cell is the average of a 16 × 16 photo block (summed-area table). A face-centred vignette fades the room into the card colour. Dark theme maps luminance onto an 11-stop ember ramp; light theme snaps graded colour to a 18-colour risograph palette in OKLab space. Contribution levels come from luminance quantiles of the 280 column-bands, so the strip always spans all five levels.

**GIF encoder — `scripts/lib/gif.ts`.** Written for this project: seeded global palette + median-cut for photo colours, delta frames (unchanged pixels become transparent), duplicate-frame merging (228 rendered frames → ~138 stored frames), and a standard variable-width LZW codec. Result: 640 × 640, 20 fps, 2.6 MB (dark) and 2.5 MB (light).

## 2. Portrait hero cover — `scripts/build-hero-portrait.ts`

Four PNG plates that frame the supplied monochrome pixel portrait (`source/portrait.png`, 237 × 410) in a ruled plate beside the outlined Instrument Serif wordmark, role line, italic tagline and a monochrome ramp: desktop 880 × 600 and mobile 341 × 708, each in dark and light themes. The portrait is embedded at native 1:1 pixels with no filter, recolour, transform or crop. Typography is outlined with opentype.js; each plate is rasterised by headless Chrome. Selected in the README with `<picture>` and combined width + colour-scheme media queries.

## 3. Animated hero banner — `scripts/build-hero.ts`

1440 × 472 SVG. Outlined wordmark with staggered rise-in, a looping light sweep clipped to the letterforms, the accent "I", role line, italic tagline, and a 12 × 12 pixel plate sampled from the same portrait that lights up in a diagonal wave. All motion is CSS keyframes inside the SVG; `prefers-reduced-motion` disables it. No scripts, no external fonts, no external references.

## 4. Activity ledger — `scripts/build-activity.ts`

Fetches the contribution calendar (GitHub GraphQL, with a public-page fallback), profile facts and per-repo language bytes, then typesets a 1200 × 470 SVG: four headline figures, a 53-week contribution calendar, legend and a language-volume bar. `.github/workflows/update-activity.yml` rebuilds and commits it daily.

## 5. Work thumbnails — `assets/work/`

16:10 crops (800 × 500, JPEG q82) taken from the projects' own screenshots in their repositories.

## Rebuild

```bash
bun install
bun run build:portrait   # GIFs + posters (needs ImageMagick for the photo crop)
bun run build:hero       # animated hero SVGs
bun run build:hero-portrait # portrait hero PNG plates (needs Chrome)
bun run build:activity   # activity SVGs (needs gh auth or GH_TOKEN)
bun run validate         # references, XML, GIF and link checks
```

Requires Bun 1.3+, ImageMagick (`magick`) on the PATH and Google Chrome (or `CHROME_PATH`) for the portrait hero plates. `ffmpeg` is not required.
