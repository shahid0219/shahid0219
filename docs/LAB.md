# The identity system — how it is built

Everything visible in this repository is generated from source in `scripts/`. No design tool, stock asset or third-party widget is involved.

## Design language

| Token | Dark theme | Light theme |
| --- | --- | --- |
| Canvas | Ink `#0B0D10` | Warm paper `#F2ECE1` |
| Ink | Paper `#F3E9DA` | Ink `#14110E` |
| Accent | Amber `#F2B24C` | Vermilion `#C8452C` |
| Hairline | `#2A2F36` | `#D5CAB6` |
| Portrait treatment | Monochrome ramp (11 stops) | Ink-on-paper monochrome ramp (11 stops) |
| Contribution greens | GitHub dark scale | GitHub light scale, paper-tinted empty cells |

- **Display type:** Instrument Serif (Regular + Italic), converted to outlines so the artwork renders identically on every device.
- **Annotation type:** DM Mono (Regular + Medium), also outlined, used for labels, captions and the contribution legend.
- **Both fonts are open source (SIL OFL 1.1).** Licence texts live in `fonts/`.
- **Theme switching:** every image is shipped twice (light + dark) and selected in the README with `<picture>` and `prefers-color-scheme`, which GitHub supports natively.

## 1. Animated pixel portrait — `scripts/build-portrait.ts`

Source: `source/portrait.png` (237 × 410), fitted to 640 × 640 on the theme canvas colour without cropping.

| Stage | Time | What happens |
| --- | --- | --- |
| Portrait | 0.00 – 1.05 s | Source monochrome portrait; a scanning line passes over it |
| Mosaic | 1.05 – 1.65 s | Block size grows from 1 px to 16 px (40 × 40 cells) |
| Break apart | 1.65 – 2.25 s | Blocks contract into 13 px squares with 2 px gaps |
| Fold | 2.45 – 3.80 s | 1,600 squares fly into a 40 × 7 contribution graph; each column's brightness sets its green level |
| Settle | 3.80 – 4.95 s | Landing pulse, legend (`LESS ▪▪▪▪▪ MORE`) fades in |
| Illuminate | 4.95 – 6.67 s | Each week-column unfolds into 40 rows; cells flash and settle into their portrait colour |
| Hold | 6.67 – 9.45 s | Finished portrait with one slow specular sweep |
| Return | 9.45 – 11.10 s | Squares close back into portrait blocks and resolve into the source portrait |
| Loop | 11.40 s | Frame 0 again — seamless |

**Tone mapping.** Each cell is the average of a 16 × 16 source block (summed-area table). A face-centred vignette fades the outer field into the card colour. Dark theme maps luminance onto an 11-stop monochrome ramp ending in warm paper white; light theme maps it onto an 11-stop ink-on-paper ramp. Contribution levels come from luminance quantiles of the 280 column-bands, so the strip always spans all five levels.

**GIF encoder — `scripts/lib/gif.ts`.** Written for this project: seeded global palette + median-cut for portrait colours, delta frames (unchanged pixels become transparent), duplicate-frame merging, and a standard variable-width LZW codec. Result: 640 × 640, 20 fps, about 1.5 MB per theme.

## 2. Animated hero banner — `scripts/build-hero.ts`

1440 × 472 SVG. Outlined wordmark with staggered rise-in, a looping light sweep clipped to the letterforms, the accent "I", role line, italic tagline, and a 12 × 12 pixel plate sampled from the same portrait that lights up in a diagonal wave. All motion is CSS keyframes inside the SVG; `prefers-reduced-motion` disables it. No scripts, no external fonts, no external references.

## 3. Activity ledger — `scripts/build-activity.ts`

Fetches the contribution calendar (GitHub GraphQL, with a public-page fallback), profile facts and per-repo language bytes, then typesets four SVGs: a 1200 × 470 wide layout and a 720 × 924 compact mobile layout for each theme. Each has four headline figures, a 53-week contribution calendar, legend and a language-volume bar. `.github/workflows/update-activity.yml` rebuilds and commits them daily.

## 4. Work thumbnails — `assets/work/`

16:10 crops (800 × 500, JPEG q82) taken from the projects' own screenshots in their repositories.

## Rebuild

```bash
bun install
bun run build:portrait   # GIFs + posters (needs ImageMagick for the portrait fit)
bun run build:hero       # hero SVGs
bun run build:activity   # activity SVGs (needs gh auth or GH_TOKEN)
bun run validate         # references, XML, GIF and link checks
```

Requires Bun 1.3+ and ImageMagick (`magick`) on the PATH. `ffmpeg` is not required.
