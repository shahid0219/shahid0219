# Source photographs

Original, unedited reference photographs of Shahid. They are kept here, separate from the generated artwork in [`../../assets/`](../../assets), so the portrait pipeline can be rebuilt from scratch.

| File | Size | Used for |
| --- | --- | --- |
| `portrait-01.jpg` | 522 × 906 | Primary reference. The 264 × 264 crop at `(104, 88)` feeds the pixel portrait, the hero pixel plate and the static posters. |
| `portrait-02.jpg` | 755 × 948 | Secondary reference (identity check while tuning the palette and crop). Not embedded in any generated asset. |

The crop and palette live in [`scripts/lib/portrait.ts`](../../scripts/lib/portrait.ts). Run `bun run build:portrait` to regenerate `assets/portrait/portrait-dark.gif`, `portrait-light.gif` and the PNG posters.
