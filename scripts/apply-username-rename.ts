// Rewrites every reference to the old GitHub username after an account rename.
// Dry-run by default; pass --apply to commit, push and update repository metadata.
//
// Usage:
//   bun run scripts/apply-username-rename.ts --to shahidbuilds
//   bun run scripts/apply-username-rename.ts --to shahidbuilds --apply
import { existsSync, readFileSync, writeFileSync, mkdtempSync, rmSync, readdirSync, statSync } from "node:fs";
import { join, relative, extname, basename } from "node:path";
import { tmpdir } from "node:os";

const OLD = "shahid0219";
const args = process.argv.slice(2);
const to = args.includes("--to") ? args[args.indexOf("--to") + 1] : null;
const apply = args.includes("--apply");
if (!to) {
  console.error("Usage: bun run scripts/apply-username-rename.ts --to <new-username> [--apply]");
  process.exit(1);
}
const NEW = to.toLowerCase();
const root = join(import.meta.dir, "..");
const PROJECT_REPOS = ["carepoint", "commerce-studio", "nexus-ai"];
const TEXT_EXT = new Set([".md", ".txt", ".html", ".htm", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".yml", ".yaml", ".py", ".css", ".svg", ".bat", ".ps1", ".toml", ".ini", ".cfg", ".example"]);
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", ".tmp", "data", "backups"]);

function run(cmd: string[], cwd?: string, allowFail = false): { code: number; out: string; err: string } {
  const p = Bun.spawnSync(cmd, { cwd, stdout: "pipe", stderr: "pipe" });
  const out = new TextDecoder().decode(p.stdout);
  const err = new TextDecoder().decode(p.stderr);
  if (p.exitCode !== 0 && !allowFail) throw new Error(`${cmd.join(" ")} failed: ${err || out}`);
  return { code: p.exitCode ?? 1, out, err };
}

function token(): string {
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN;
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  return run(["gh", "auth", "token"]).out.trim();
}

const TOKEN = token();
async function api(method: string, path: string, body?: unknown): Promise<{ status: number; json: any }> {
  const res = await fetch(`https://api.github.com${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "shahid-identity-migration",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    /* empty body */
  }
  return { status: res.status, json };
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const p = join(dir, entry);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (st.size < 2_000_000 && TEXT_EXT.has(extname(entry).toLowerCase())) out.push(p);
  }
  return out;
}

function rewriteDir(dir: string, label: string): number {
  let changed = 0;
  for (const file of walk(dir)) {
    const before = readFileSync(file, "utf8");
    if (!before.toLowerCase().includes(OLD)) continue;
    const after = before.replace(new RegExp(OLD, "gi"), NEW);
    const count = (before.match(new RegExp(OLD, "gi")) ?? []).length;
    changed += count;
    console.log(`  ${label}: ${relative(dir, file)} (${count} replacement${count === 1 ? "" : "s"})`);
    if (apply) writeFileSync(file, after);
  }
  return changed;
}

async function main() {
  console.log(`Migration: ${OLD} -> ${NEW} (${apply ? "APPLY" : "dry run"})\n`);

  // 1. Verify the rename happened on GitHub.
  const newUser = await api("GET", `/users/${NEW}`);
  const oldUser = await api("GET", `/users/${OLD}`);
  if (newUser.status !== 200) {
    console.error(`✗ GitHub user "${NEW}" does not exist. Change the username first (Settings → Account → Change username).`);
    process.exit(1);
  }
  if (oldUser.status === 200 && oldUser.json?.id === newUser.json?.id) {
    console.error(`✗ "${OLD}" still resolves to the same account. Finish the rename on GitHub first.`);
    process.exit(1);
  }
  if (oldUser.status === 200) {
    console.warn(`! "${OLD}" still belongs to another account (id ${oldUser.json?.id}). Continuing, but old links will not redirect to ${NEW}.`);
  }
  console.log(`✓ ${NEW} exists (id ${newUser.json.id})`);

  // 2. Profile repository: make sure it is named <new>/<new>.
  const profileRepo = await api("GET", `/repos/${NEW}/${NEW}`);
  if (profileRepo.status === 404) {
    const alt = await api("GET", `/repos/${NEW}/${OLD}`);
    if (alt.status === 200) {
      console.log(`→ Renaming profile repository ${NEW}/${OLD} -> ${NEW}/${NEW}`);
      if (apply) {
        const r = await api("PATCH", `/repos/${NEW}/${OLD}`, { name: NEW });
        if (r.status !== 200) throw new Error(`rename failed: ${JSON.stringify(r.json)}`);
      }
    } else {
      console.warn(`! Profile repository ${NEW}/${NEW} not found; skipping profile repo rewrite.`);
    }
  } else if (profileRepo.status === 200) {
    console.log(`✓ Profile repository ${NEW}/${NEW} exists`);
  }

  // 3. Rewrite the profile repository (this working copy).
  console.log("\nProfile repository:");
  const profileCount = rewriteDir(root, "profile");
  if (apply && profileCount > 0) {
    run(["git", "add", "-A"], root);
    const st = run(["git", "status", "--porcelain"], root);
    if (st.out.trim()) {
      run(["git", "commit", "-m", `chore: update references for @${NEW}`], root);
      run(["git", "remote", "set-url", "origin", `https://github.com/${NEW}/${NEW}.git`], root, true);
      run(["git", "push", "origin", "HEAD"], root);
      console.log("  pushed profile repository");
    }
  }
  if (apply) {
    const meta = await api("PATCH", `/repos/${NEW}/${NEW}`, {
      description: "GitHub profile of Shahid — Developer | Creative Technologist | Builder. Generated artwork, animated pixel portrait and living activity ledger.",
      homepage: `https://github.com/${NEW}`,
      has_wiki: false,
    });
    console.log(`  metadata: HTTP ${meta.status}`);
  }

  // 4. Project repositories: clone, rewrite, commit, push, update metadata.
  const tmp = mkdtempSync(join(tmpdir(), "rename-"));
  try {
    for (const repo of PROJECT_REPOS) {
      console.log(`\n${repo}:`);
      const info = await api("GET", `/repos/${NEW}/${repo}`);
      if (info.status !== 200) {
        console.warn(`  ! ${NEW}/${repo} not found, skipping`);
        continue;
      }
      const dir = join(tmp, repo);
      run(["git", "clone", "--quiet", `https://x-access-token:${TOKEN}@github.com/${NEW}/${repo}.git`, dir]);
      const count = rewriteDir(dir, repo);
      if (count === 0) {
        console.log("  no references to update");
      } else if (apply) {
        run(["git", "add", "-A"], dir);
        run(["git", "-c", `user.name=${NEW}`, "-c", `user.email=${NEW}@users.noreply.github.com`, "commit", "-m", `chore: update links for @${NEW}`], dir);
        run(["git", "push", "origin", "HEAD:main"], dir);
        console.log(`  pushed ${count} replacements`);
      }
      if (apply) {
        const desc: string = info.json.description ?? "";
        const home: string = info.json.homepage ?? "";
        const patch: Record<string, string> = {};
        if (desc.toLowerCase().includes(OLD)) patch.description = desc.replace(new RegExp(OLD, "gi"), NEW);
        if (home.toLowerCase().includes(OLD)) patch.homepage = home.replace(new RegExp(OLD, "gi"), NEW);
        if (Object.keys(patch).length > 0) {
          const r = await api("PATCH", `/repos/${NEW}/${repo}`, patch);
          console.log(`  metadata: HTTP ${r.status}`);
        }
      }
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  console.log(`\n${apply ? "Done." : "Dry run complete. Re-run with --apply to write, commit and push."}`);
  if (!apply) console.log("No files were modified.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
