# Repository audit — 2026-12-16

Scope: the three public repositories of `shahid0219` (`carepoint`, `commerce-studio`, `nexus-ai`). No project files were deleted or rewritten. Metadata updates were applied through the GitHub API; content recommendations are listed for approval.

## Inventory

| Repository | Stack | GitHub size | Live site | README | Topics | Licence |
| --- | --- | --- | --- | --- | --- | --- |
| `carepoint` | React 19, TypeScript, Vite 7, Tailwind CSS 4, Bun, SQLite | 3.1 MB | none (needs local Bun server) | 6.9 KB, strong | none → **added** | none |
| `commerce-studio` | React 19, TypeScript, Vite 8, Tailwind CSS 3, React Router 7 | 23.4 MB | Pages, HTTP 200 | 8.9 KB, strong | none → **added** | none |
| `nexus-ai` | Python 3.10, FastAPI, SQLite, React 18, Vite 5, Ollama, Docker | 4.4 MB | Pages, HTTP 200 | 12.2 KB, very strong | 7 → **9** (added `automation`, `productivity`) | none |

All relative links and images in the three READMEs resolve. All external links checked in the profile README return HTTP 200.

## Strongest projects worth showcasing

1. **NEXUS AI** — deepest engineering story: 119 passing tests, approval gate, local LLM routing with labelled fallback, Docker, security and deployment docs. Lead with it for backend / AI credibility.
2. **Commerce Studio** — the most visual and the only full click-through demo with a live URL. Best first click for recruiters and clients.
3. **CarePoint** — full-stack product thinking: bilingual UI, booking validation shared client/server, SQLite persistence, deterministic receptionist. Strong supporting piece; needs a hosted demo to travel further.

All three are now featured in the profile README with 16:10 thumbnails, one-line positioning, stack and links.

## Per-repository findings

### `carepoint`
- **Strengths:** honest README (limitations, fictional-demo notice, privacy), clear run instructions, 5 real screenshots, clean file layout.
- **Gaps:** no topics; no homepage; description says "rule-based AI receptionist" while the README correctly says it is deliberately *not* an LLM; no licence; admin React screens are documented placeholders.
- **Applied:** description reworded to "deterministic, rule-based receptionist"; 9 topics added.
- **Recommended (not done):** host a demo (for example a container on a small host, since Pages cannot run the Bun API); add a short GIF of the receptionist in the README; add a licence.

### `commerce-studio`
- **Strengths:** excellent "Demonstrations vs. production integrations" table; live Pages demo works; current screenshot set is complete and matches the README.
- **Gaps:** description repeats the live URL that already lives in the homepage field; no topics; no licence; repository weight (23.4 MB) comes from 41 screenshots — many are older `before-*`, `after-*` and `*-final.png` iterations — plus 20 design-reference files.
- **Applied:** description shortened; 8 topics added.
- **Recommended (not done, needs approval):** move superseded screenshots to `screenshots/archive/` (or delete them) to cut clone size; keep the 7 current captures; add a licence.

### `nexus-ai`
- **Strengths:** best-documented repository (architecture, security, deployment, test report, changelog); CI + Pages workflows; honest status table.
- **Gaps:** stale internal docs — `docs/GITHUB_PROFILE_PREVIEW.md` still says the account has 0 public repositories and that the profile repository does not exist; `PROJECT_STATE.md` and `TASKS.md` claim the profile repository was created earlier (it was not; it is created now). No licence.
- **Applied:** topics extended with `automation`, `productivity`; a "superseded" note added to the top of `docs/GITHUB_PROFILE_PREVIEW.md`.
- **Recommended (not done):** refresh the status lines in `PROJECT_STATE.md` / `TASKS.md`; add a licence.

## Existing assets worth preserving

- `carepoint/screenshots/*.jpg` — 5 current captures (used for the profile thumbnail).
- `commerce-studio/screenshots/*-final-v2.png` and `mobile-homepage-final.png` — current presentation set; `design-reference/` — original Stitch handoff, useful provenance.
- `nexus-ai/site/` — static project site and its 6 screenshots; `TEST_REPORT.md`, `ARCHITECTURE.md`, `SECURITY.md`.
- Git history of all three repositories is linear and untouched.

## Outdated or broken references

- `shahid0219` appears in 51 places across the three repositories (READMEs, `site/index.html`, docs, user-agent strings, tests). All currently resolve. After the account rename, `scripts/apply-username-rename.ts` rewrites them and updates homepage URLs and descriptions.
- `nexus-ai/docs/GITHUB_PROFILE_PREVIEW.md` — superseded (annotated).
- `nexus-ai/PROJECT_STATE.md:58`, `TASKS.md:92` — claim the profile repo already existed (recommend correcting).

## Presentation opportunities

- Pin the profile repository and the three projects on the GitHub profile.
- Add a public contact email or website in the profile settings and mirror it in the README Contact section.
- Add a licence to each project repository.
- Add short demo GIFs to `carepoint` and `commerce-studio` READMEs (the portrait pipeline in this repository can be reused as a template).
