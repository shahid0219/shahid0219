# Username migration — `shahid0219` → `shahidbuilds`

## Status (checked 2026-12-16)

| Check | Result |
| --- | --- |
| `github.com/shahidbuilds` | **Taken.** Account `ShahidBuilds` (id `299128827`), created 2026-07-02, 0 public repositories, no name or bio, custom pixel avatar. |
| `shahid-builds` | Taken. |
| Available fallbacks | `builtbyshahid`, `shahidbuilds-dev`, `shahidbuilds1`, `shahidblds`, `shahidbuilds-ai` |

GitHub usernames are case-insensitive, so `shahidbuilds` cannot be claimed while the `ShahidBuilds` account exists.

## What is already done

- Profile repository `shahid0219/shahid0219` created and published with the new README, artwork and generator scripts.
- Profile bio updated to the new identity.
- Repository descriptions and topics refreshed for `carepoint`, `commerce-studio` and `nexus-ai`.
- `scripts/apply-username-rename.ts` prepared to rewrite every reference after the rename.

## What only you can do (account level)

GitHub does not allow changing a username through the API. It needs your password / passkey confirmation in the browser.

1. **If `ShahidBuilds` is your own second account:** sign in to it → Settings → Account → *Change username* → rename it to something else (for example `shahidbuilds-archive`). Then continue with step 2.
2. **If `ShahidBuilds` is not yours:** choose an available fallback from the table above (or any free name). The artwork does not hard-code the handle, so nothing needs redesigning.
3. Sign in to `shahid0219` → **Settings → Account → Change username** → enter the new name → confirm.
   - GitHub automatically renames `shahid0219/shahid0219` to `<new>/<new>` and keeps redirects for old repository URLs.
   - Your GitHub Pages URLs change from `shahid0219.github.io/...` to `<new>.github.io/...`.
   - Your local git remotes and `gh` login still point at the old name; update them (step 5 below).

## After the rename — run the prepared script

From this repository (needs `gh` logged in as the account):

```bash
# 1. Preview every change (no writes)
bun run scripts/apply-username-rename.ts --to <new-username>

# 2. Apply: rewrite references, commit and push, update repo metadata
bun run scripts/apply-username-rename.ts --to <new-username> --apply
```

The script:

- verifies `<new-username>` exists and the old login is gone;
- renames the profile repository if GitHub did not do it automatically;
- rewrites `shahid0219` → `<new-username>` in the profile repository (README, docs, script defaults) and pushes;
- clones each project repository, rewrites tracked text files (README, `site/index.html`, docs, user-agent strings, tests), commits and pushes to `main`;
- updates each repository's description and homepage URL.

## Manual checklist after the rename

- [ ] Update local git remotes: `git remote set-url origin https://github.com/<new>/<repo>.git` in each local clone.
- [ ] Re-run `gh auth setup-git` or re-login if `gh` complains about the old login.
- [ ] Confirm GitHub Pages rebuilt for `commerce-studio` and `nexus-ai` under the new URL.
- [ ] Pin repositories on the profile: **Profile → Customize your pins** → `shahid0219` profile repo (now `<new>/<new>`), `carepoint`, `commerce-studio`, `nexus-ai`.
- [ ] Optional: add a public email, website, location or social links in **Settings → Public profile**; the README Contact section can then list them.
- [ ] Optional: add a licence to the three project repositories.
- [ ] Re-run `bun run validate` inside the profile repository to confirm every link resolves.
