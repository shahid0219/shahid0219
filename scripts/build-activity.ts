// Builds the activity ledger (contribution calendar + stats + language volume)
// as light and dark SVGs from live GitHub data. Refreshed daily by a workflow.
// Usage: bun run scripts/build-activity.ts [--login shahid0219] [--offline]
import { join } from "node:path";
import { mkdirSync } from "node:fs";
import { loadFonts, textPath, measure, rightAligned } from "./lib/type.ts";
import { THEMES } from "./lib/portrait.ts";
import { hexToRgb } from "./lib/color.ts";

const root = join(import.meta.dir, "..");
const fonts = loadFonts(join(root, "fonts"));
const W = 1200;
const H = 470;

const args = process.argv.slice(2);
const loginArg = args.includes("--login") ? args[args.indexOf("--login") + 1] : null;
const LOGIN = loginArg ?? process.env.PROFILE_LOGIN ?? "shahid0219";

interface Day { date: string; count: number; }
interface ActivityData {
  login: string;
  weeks: Day[][]; // 53 weeks x 7 days
  total: number;
  publicRepos: number;
  createdAt: string;
  languages: Array<{ name: string; bytes: number }>;
}

function ghToken(): string | null {
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN;
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  const proc = Bun.spawnSync(["gh", "auth", "token"], { stdout: "pipe", stderr: "pipe" });
  if (proc.exitCode === 0) return new TextDecoder().decode(proc.stdout).trim();
  return null;
}

async function graphql(token: string | null, query: string, variables: Record<string, unknown>): Promise<any> {
  const headers: Record<string, string> = { "Content-Type": "application/json", "User-Agent": "shahid-profile-artwork" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch("https://api.github.com/graphql", { method: "POST", headers, body: JSON.stringify({ query, variables }) });
  const json: any = await res.json();
  if (!res.ok || json.errors) throw new Error(`GraphQL error: ${JSON.stringify(json.errors ?? json).slice(0, 300)}`);
  return json.data;
}

async function rest(token: string | null, path: string): Promise<any> {
  const headers: Record<string, string> = { "User-Agent": "shahid-profile-artwork", Accept: "application/vnd.github+json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`https://api.github.com${path}`, { headers });
  if (!res.ok) throw new Error(`REST ${path} -> ${res.status}`);
  return res.json();
}

// Fallback: scrape the public contributions HTML fragment (no token needed).
async function scrapeCalendar(username: string): Promise<Day[][]> {
  const res = await fetch(`https://github.com/users/${username}/contributions`, { headers: { "User-Agent": "Mozilla/5.0" } });
  const html = await res.text();
  const days: Day[] = [];
  const cellRe = /<td[^>]*data-date="(\d{4}-\d{2}-\d{2})"[^>]*>/g;
  let m: RegExpExecArray | null;
  while ((m = cellRe.exec(html))) days.push({ date: m[1], count: 0 });
  const tipRe = /<tool-tip[^>]*for="([^"]+)"[^>]*>([^<]+)<\/tool-tip>/g;
  const idToDate = new Map<string, string>();
  const idRe = /<td[^>]*id="([^"]+)"[^>]*data-date="(\d{4}-\d{2}-\d{2})"[^>]*>/g;
  // id may come before or after data-date; capture both orders.
  const tdRe = /<td([^>]*)>/g;
  let td: RegExpExecArray | null;
  while ((td = tdRe.exec(html))) {
    const attrs = td[1];
    const id = /id="([^"]+)"/.exec(attrs)?.[1];
    const date = /data-date="([^"]+)"/.exec(attrs)?.[1];
    if (id && date) idToDate.set(id, date);
  }
  const counts = new Map<string, number>();
  let tip: RegExpExecArray | null;
  while ((tip = tipRe.exec(html))) {
    const date = idToDate.get(tip[1]);
    const num = /(\d+)\s+contribution/.exec(tip[2]);
    if (date) counts.set(date, num ? parseInt(num[1], 10) : 0);
  }
  for (const d of days) d.count = counts.get(d.date) ?? 0;
  if (days.length === 0) throw new Error("could not parse contributions HTML");
  // Group into Sunday-first weeks.
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  const weeks: Day[][] = [];
  let current: Day[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const dow = new Date(sorted[i].date + "T00:00:00Z").getUTCDay();
    if (i === 0) {
      for (let k = 0; k < dow; k++) current.push({ date: "", count: 0 });
    }
    current.push(sorted[i]);
    if (current.length === 7) {
      weeks.push(current);
      current = [];
    }
  }
  if (current.length > 0) {
    while (current.length < 7) current.push({ date: "", count: 0 });
    weeks.push(current);
  }
  return weeks;
}

async function fetchData(): Promise<ActivityData> {
  const token = ghToken();
  const [profile, repos] = await Promise.all([
    rest(token, `/users/${LOGIN}`),
    rest(token, `/users/${LOGIN}/repos?per_page=100&sort=pushed`),
  ]);
  const repoList = (repos as any[]).filter((r) => !r.fork && !r.private);
  const languageTotals = new Map<string, number>();
  for (const repo of repoList) {
    try {
      const langs = (await rest(token, `/repos/${LOGIN}/${repo.name}/languages`)) as Record<string, number>;
      for (const [name, bytes] of Object.entries(langs)) languageTotals.set(name, (languageTotals.get(name) ?? 0) + bytes);
    } catch {
      // ignore single-repo failure
    }
  }
  const languages = [...languageTotals.entries()].map(([name, bytes]) => ({ name, bytes })).sort((a, b) => b.bytes - a.bytes);

  let weeks: Day[][];
  let total: number;
  try {
    const data = await graphql(
      token,
      `query($login:String!){ user(login:$login){ contributionsCollection { contributionCalendar { totalContributions weeks { contributionDays { date contributionCount } } } } } }`,
      { login: LOGIN },
    );
    const cal = data.user.contributionsCollection.contributionCalendar;
    total = cal.totalContributions;
    weeks = cal.weeks.map((w: any) => w.contributionDays.map((d: any) => ({ date: d.date, count: d.contributionCount })));
  } catch (err) {
    console.warn("GraphQL failed, falling back to public contributions page:", (err as Error).message);
    weeks = await scrapeCalendar(LOGIN);
    total = weeks.flat().reduce((s, d) => s + d.count, 0);
  }
  return {
    login: LOGIN,
    weeks,
    total,
    publicRepos: profile.public_repos,
    createdAt: profile.created_at,
    languages,
  };
}

interface Stats { total: number; activeDays: number; bestDay: number; currentStreak: number; longestStreak: number; }

function computeStats(weeks: Day[][]): Stats {
  const days = weeks.flat().filter((d) => d.date);
  let activeDays = 0, bestDay = 0, run = 0, longestStreak = 0;
  for (const d of days) {
    if (d.count > 0) {
      activeDays++;
      run++;
      if (run > longestStreak) longestStreak = run;
      if (d.count > bestDay) bestDay = d.count;
    } else run = 0;
  }
  let currentStreak = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].count > 0) currentStreak++;
    else if (i === days.length - 1) continue; // today may still be empty
    else break;
  }
  if (currentStreak > 0 && days.length >= 2 && days[days.length - 1].count === 0 && days[days.length - 2].count === 0) currentStreak = 0;
  return { total: days.reduce((s, d) => s + d.count, 0), activeDays, bestDay, currentStreak, longestStreak };
}

function level(count: number): number {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count === 2) return 2;
  if (count <= 4) return 3;
  return 4;
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

function buildSvg(data: ActivityData, stats: Stats, key: "dark" | "light"): string {
  const theme = THEMES[key];
  const t =
    key === "dark"
      ? { bg: "#0B0D10", ink: "#F3E9DA", muted: "#8C8579", hairline: "#2A2F36", accent: "#F2B24C", panel: "#14181E" }
      : { bg: "#F2ECE1", ink: "#14110E", muted: "#7D7263", hairline: "#D5CAB6", accent: "#C8452C", panel: "#E9E0D1" };
  const hex = (c: number[]) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
  const green = theme.greens.map(hex);

  const parts: string[] = [];
  const text = (font: any, str: string, x: number, y: number, size: number, tracking: number, fill: string, weight = "regular") => {
    const { d } = textPath(font, str, x, y, size, tracking);
    return `<path d="${d}" fill="${fill}"/>`;
  };
  const mono = fonts.monoRegular;
  const monoM = fonts.monoMedium;

  // Frame + header.
  parts.push(`<rect width="${W}" height="${H}" fill="${t.bg}"/>`);
  parts.push(`<line x1="56" y1="26" x2="${W - 56}" y2="26" stroke="${t.hairline}" stroke-width="1"/>`);
  parts.push(`<line x1="56" y1="446" x2="${W - 56}" y2="446" stroke="${t.hairline}" stroke-width="1"/>`);
  parts.push(text(monoM, "ACTIVITY LEDGER — LAST 12 MONTHS", 56, 58, 14, 0.14, t.ink));
  parts.push(`<path d="${rightAligned(mono, "REFRESHED DAILY · GITHUB ACTIONS", W - 56, 58, 12, 0.14)}" fill="${t.muted}"/>`);

  // Stat columns.
  const cols = [
    { label: "CONTRIBUTIONS / 365 DAYS", value: stats.total },
    { label: "ACTIVE DAYS", value: stats.activeDays },
    { label: "BEST DAY", value: stats.bestDay },
    { label: "PUBLIC REPOSITORIES", value: data.publicRepos },
  ];
  const colW = 262;
  cols.forEach((c, i) => {
    const x = 56 + i * colW;
    if (i > 0) parts.push(`<line x1="${x - 24}" y1="92" x2="${x - 24}" y2="188" stroke="${t.hairline}" stroke-width="1"/>`);
    parts.push(text(monoM, `0${i + 1}`, x, 100, 12, 0.16, t.accent));
    parts.push(text(fonts.serif, String(c.value), x, 160, 72, 0.0, t.ink));
    parts.push(text(mono, c.label, x, 184, 11.5, 0.14, t.muted));
  });
  // Small streak notes under the stats (second line).
  parts.push(`<path d="${rightAligned(mono, `CURRENT STREAK ${stats.currentStreak}D · LONGEST ${stats.longestStreak}D`, W - 56, 100, 11.5, 0.1)}" fill="${t.muted}"/>`);

  // Contribution calendar.
  const gx = 100, gy = 250, pitch = 17, cell = 13;
  const cols2 = data.weeks.length;
  parts.push(text(monoM, "CONTRIBUTION CALENDAR", 56, 228, 12, 0.16, t.ink));
  // Weekday labels.
  for (const [row, label] of [[1, "MON"], [3, "WED"], [5, "FRI"]] as Array<[number, string]>) {
    parts.push(text(mono, label, 56, gy + row * pitch + 10.5, 10, 0.1, t.muted));
  }
  // Month labels.
  let lastMonth = -1;
  let lastLabelX = -100;
  for (let w = 0; w < cols2 - 1; w++) {
    const firstDay = data.weeks[w].find((d) => d.date);
    if (!firstDay) continue;
    const month = new Date(firstDay.date + "T00:00:00Z").getUTCMonth();
    if (month !== lastMonth) {
      const x = gx + w * pitch;
      if (x - lastLabelX >= 30) {
        parts.push(text(mono, MONTHS[month], x, gy - 10, 10, 0.12, t.muted));
        lastLabelX = x;
      }
      lastMonth = month;
    }
  }
  // Cells.
  for (let w = 0; w < cols2; w++) {
    const week = data.weeks[w];
    for (let d = 0; d < 7; d++) {
      const day = week[d];
      if (!day || !day.date) continue;
      const lv = level(day.count);
      const x = gx + w * pitch;
      const y = gy + d * pitch;
      parts.push(`<rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2.6" fill="${green[lv]}"/>`);
    }
  }
  // Legend + languages on the right.
  const rx = 1024;
  parts.push(text(monoM, "LESS", rx, gy + 10, 10, 0.12, t.muted));
  for (let i = 0; i < 5; i++) {
    parts.push(`<rect x="${rx + 38 + i * 17}" y="${gy}" width="${cell}" height="${cell}" rx="2.6" fill="${green[i]}"/>`);
  }
  parts.push(`<path d="${rightAligned(mono, "MORE", W - 56, gy + 10, 10, 0.12)}" fill="${t.muted}"/>`);

  // Language volume bar.
  const totalBytes = data.languages.reduce((s, l) => s + l.bytes, 0) || 1;
  const top = data.languages.slice(0, 4);
  const otherBytes = data.languages.slice(4).reduce((s, l) => s + l.bytes, 0);
  const entries = [...top.map((l) => ({ name: l.name, bytes: l.bytes })), ...(otherBytes > 0 ? [{ name: "Other", bytes: otherBytes }] : [])];
  const swatches = [t.accent, green[4], key === "dark" ? "#B45F33" : "#8B6A51", t.muted, t.hairline];
  const barY = gy + 36;
  let bx = rx;
  const barW = W - 56 - rx;
  parts.push(text(monoM, "LANGUAGE VOLUME", rx, barY + 12, 10.5, 0.14, t.muted));
  const barTop = barY + 20;
  parts.push(`<rect x="${rx}" y="${barTop}" width="${barW}" height="6" rx="3" fill="${t.hairline}"/>`);
  entries.forEach((e, i) => {
    const w = Math.max(2, (e.bytes / totalBytes) * barW);
    if (bx + w > rx + barW) return;
    parts.push(`<rect x="${bx.toFixed(1)}" y="${barTop}" width="${Math.max(1, w - 2).toFixed(1)}" height="6" rx="2" fill="${swatches[i]}"/>`);
    bx += w;
  });
  entries.forEach((e, i) => {
    const y = barTop + 26 + i * 15;
    const pct = Math.round((e.bytes / totalBytes) * 100);
    parts.push(`<rect x="${rx}" y="${y - 7}" width="7" height="7" rx="1.5" fill="${swatches[i]}"/>`);
    parts.push(text(mono, e.name.toUpperCase(), rx + 14, y, 10, 0.1, t.ink));
    parts.push(`<path d="${rightAligned(mono, `${pct}%`, W - 56, y, 10, 0.08)}" fill="${t.muted}"/>`);
  });

  // Footer.
  parts.push(text(mono, `SOURCE — GITHUB CONTRIBUTION GRAPH FOR @${data.login.toUpperCase()}`, 56, 465, 10, 0.14, t.muted));
  parts.push(`<path d="${rightAligned(mono, "SINCE " + new Date(data.createdAt).getUTCFullYear(), W - 56, 465, 10, 0.14)}" fill="${t.muted}"/>`);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="atitle adesc">
<title id="atitle">Activity ledger for ${data.login}</title>
<desc id="adesc">${stats.total} contributions in the last 12 months, ${stats.activeDays} active days, best day ${stats.bestDay}, ${data.publicRepos} public repositories, with a contribution calendar and language volume bar.</desc>
${parts.join("\n")}
</svg>
`;
}

// Compact layout for narrow screens, selected in the README with a max-width media query.
// 720 x 924 viewBox: 2 x 2 stats, full-year calendar, two-column language legend.
function buildMobileSvg(data: ActivityData, stats: Stats, key: "dark" | "light"): string {
  const theme = THEMES[key];
  const t =
    key === "dark"
      ? { bg: "#0B0D10", ink: "#F3E9DA", muted: "#8C8579", hairline: "#2A2F36", accent: "#F2B24C" }
      : { bg: "#F2ECE1", ink: "#14110E", muted: "#7D7263", hairline: "#D5CAB6", accent: "#C8452C" };
  const hex = (c: number[]) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
  const green = theme.greens.map(hex);
  const mono = fonts.monoRegular;
  const monoM = fonts.monoMedium;
  const W = 720;
  const H = 924;
  const M = 36;
  const parts: string[] = [];
  const text = (font: any, str: string, x: number, y: number, size: number, tracking: number, fill: string) => {
    const { d } = textPath(font, str, x, y, size, tracking);
    return `<path d="${d}" fill="${fill}"/>`;
  };
  const right = (str: string, xRight: number, y: number, size: number, tracking: number, fill: string) =>
    `<path d="${rightAligned(mono, str, xRight, y, size, tracking)}" fill="${fill}"/>`;

  parts.push(`<rect width="${W}" height="${H}" fill="${t.bg}"/>`);
  parts.push(`<line x1="${M}" y1="24" x2="${W - M}" y2="24" stroke="${t.hairline}" stroke-width="1"/>`);
  parts.push(text(monoM, "ACTIVITY LEDGER — LAST 12 MONTHS", M, 66, 22, 0.14, t.ink));
  parts.push(text(mono, "REFRESHED DAILY · GITHUB ACTIONS", M, 98, 16, 0.14, t.muted));
  parts.push(`<line x1="${M}" y1="118" x2="${W - M}" y2="118" stroke="${t.hairline}" stroke-width="1"/>`);

  // Four headline figures in a 2 x 2 grid.
  const cols = [
    { label: "CONTRIBUTIONS", sub: "LAST 365 DAYS", value: stats.total },
    { label: "ACTIVE DAYS", sub: "", value: stats.activeDays },
    { label: "BEST DAY", sub: "", value: stats.bestDay },
    { label: "PUBLIC REPOSITORIES", sub: "", value: data.publicRepos },
  ];
  cols.forEach((c, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = M + col * 336;
    const top = 140 + row * 200;
    if (col === 1) parts.push(`<line x1="${M + 318}" y1="${top - 8}" x2="${M + 318}" y2="${top + 140}" stroke="${t.hairline}" stroke-width="1"/>`);
    parts.push(text(monoM, `0${i + 1}`, x, top, 15, 0.16, t.accent));
    parts.push(text(fonts.serif, String(c.value), x, top + 88, 100, 0.0, t.ink));
    parts.push(text(monoM, c.label, x, top + 124, 20, 0.08, t.ink));
    if (c.sub) parts.push(text(mono, c.sub, x, top + 148, 15, 0.14, t.muted));
  });
  parts.push(`<line x1="${M}" y1="308" x2="${W - M}" y2="308" stroke="${t.hairline}" stroke-width="1"/>`);
  parts.push(`<line x1="${M}" y1="512" x2="${W - M}" y2="512" stroke="${t.hairline}" stroke-width="1"/>`);

  // Contribution calendar.
  const pitch = 11.4;
  const cell = 8.8;
  const gx = 72;
  const gy = 592;
  const cols2 = data.weeks.length;
  parts.push(text(monoM, "CONTRIBUTION CALENDAR", M, 550, 20, 0.12, t.ink));
  parts.push(right(`STREAK ${stats.currentStreak}D · LONGEST ${stats.longestStreak}D`, W - M, 550, 15, 0.08, t.muted));
  for (const [row, label] of [[1, "MON"], [3, "WED"], [5, "FRI"]] as Array<[number, string]>) {
    parts.push(text(mono, label, M, gy + row * pitch + 8, 13, 0.08, t.muted));
  }
  let lastMonth = -1;
  let lastLabelX = -100;
  for (let w = 0; w < cols2 - 1; w++) {
    const firstDay = data.weeks[w].find((d) => d.date);
    if (!firstDay) continue;
    const month = new Date(firstDay.date + "T00:00:00Z").getUTCMonth();
    if (month !== lastMonth) {
      const x = gx + w * pitch;
      if (x - lastLabelX >= 34) {
        parts.push(text(mono, MONTHS[month], x, gy - 12, 15, 0.1, t.muted));
        lastLabelX = x;
      }
      lastMonth = month;
    }
  }
  for (let w = 0; w < cols2; w++) {
    const week = data.weeks[w];
    for (let d = 0; d < 7; d++) {
      const day = week[d];
      if (!day || !day.date) continue;
      const x = gx + w * pitch;
      const y = gy + d * pitch;
      parts.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${cell}" height="${cell}" rx="1.9" fill="${green[level(day.count)]}"/>`);
    }
  }
  const legendY = 696;
  parts.push(text(monoM, "LESS", M, legendY, 16, 0.12, t.muted));
  for (let i = 0; i < 5; i++) {
    parts.push(`<rect x="${M + 46 + i * 15}" y="${legendY - 12}" width="11" height="11" rx="2.4" fill="${green[i]}"/>`);
  }
  parts.push(text(monoM, "MORE", M + 46 + 5 * 15 + 8, legendY, 16, 0.12, t.muted));

  // Language volume bar and two-column legend.
  const totalBytes = data.languages.reduce((s, l) => s + l.bytes, 0) || 1;
  const top = data.languages.slice(0, 4);
  const otherBytes = data.languages.slice(4).reduce((s, l) => s + l.bytes, 0);
  const entries = [...top, ...(otherBytes > 0 ? [{ name: "Other", bytes: otherBytes }] : [])];
  const swatches = [t.accent, green[4], key === "dark" ? "#B45F33" : "#8B6A51", t.muted, t.hairline];
  parts.push(text(monoM, "LANGUAGE VOLUME", M, 740, 20, 0.12, t.ink));
  const barTop = 754;
  const barW = W - 2 * M;
  parts.push(`<rect x="${M}" y="${barTop}" width="${barW}" height="8" rx="4" fill="${t.hairline}"/>`);
  let bx = M;
  entries.forEach((e, i) => {
    const w = Math.max(3, (e.bytes / totalBytes) * barW);
    if (bx + w > M + barW) return;
    parts.push(`<rect x="${bx.toFixed(1)}" y="${barTop}" width="${Math.max(2, w - 2).toFixed(1)}" height="8" rx="2.5" fill="${swatches[i]}"/>`);
    bx += w;
  });
  entries.forEach((e, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = M + col * 332;
    const y = 798 + row * 30;
    const pct = Math.round((e.bytes / totalBytes) * 100);
    parts.push(`<rect x="${x}" y="${y - 10}" width="9" height="9" rx="2" fill="${swatches[i]}"/>`);
    parts.push(text(mono, e.name.toUpperCase(), x + 16, y, 18, 0.08, t.ink));
    parts.push(right(`${pct}%`, x + 316, y, 17, 0.06, t.muted));
  });

  // Footer.
  parts.push(`<line x1="${M}" y1="${H - 46}" x2="${W - M}" y2="${H - 46}" stroke="${t.hairline}" stroke-width="1"/>`);
  parts.push(text(mono, `SOURCE — GITHUB CONTRIBUTION GRAPH FOR @${data.login.toUpperCase()}`, M, H - 22, 14, 0.12, t.muted));
  parts.push(right("SINCE " + new Date(data.createdAt).getUTCFullYear(), W - M, H - 22, 14, 0.12, t.muted));

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="mtitle mdesc">
<title id="mtitle">Activity ledger for ${data.login}</title>
<desc id="mdesc">${stats.total} contributions in the last 12 months, ${stats.activeDays} active days, best day ${stats.bestDay}, ${data.publicRepos} public repositories, with a contribution calendar and language volume bar.</desc>
${parts.join("\n")}
</svg>
`;
}

async function main() {
  const data = await fetchData();
  const stats = computeStats(data.weeks);
  const outDir = join(root, "assets", "activity");
  mkdirSync(outDir, { recursive: true });
  for (const key of ["dark", "light"] as const) {
    const svg = buildSvg(data, stats, key);
    await Bun.write(join(outDir, `activity-${key}.svg`), svg);
    const mobile = buildMobileSvg(data, stats, key);
    await Bun.write(join(outDir, `activity-${key}-mobile.svg`), mobile);
    console.log(`wrote assets/activity/activity-${key}.svg (${(svg.length / 1024).toFixed(1)} KB) and activity-${key}-mobile.svg (${(mobile.length / 1024).toFixed(1)} KB)`);
  }
  console.log(`login=${data.login} weeks=${data.weeks.length} total=${stats.total} activeDays=${stats.activeDays} bestDay=${stats.bestDay} streak=${stats.currentStreak}/${stats.longestStreak} repos=${data.publicRepos}`);
  console.log("languages:", data.languages.slice(0, 6).map((l) => `${l.name}=${l.bytes}`).join(", "));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
