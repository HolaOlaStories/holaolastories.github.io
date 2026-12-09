// Jednorazowo (przed pierwszym wdrożeniem z IndexNow): daty ostatniej zmiany treści z historii repozytorium.
// Buduje każdy commit gałęzi po kolei, liczy odcisk treści (scripts/lastmod.mjs) każdej strony z mapy HEAD
// i zapisuje lastmod-seed.json: dla każdej strony odcisk z HEAD i dzień (czas warszawski) commitu,
// od którego treść tej strony jest taka jak teraz.
// Uruchomienie: node scripts/lastmod-seed.mjs   (wymaga zainstalowanych node_modules)
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fingerprint, fileFor } from "./lastmod.mjs";

const repo = resolve(".");
const git = (...a) => execFileSync("git", a, { cwd: repo, encoding: "utf8", env: { ...process.env, TZ: "Europe/Warsaw" } }).trim();
const commits = git("rev-list", "--reverse", "HEAD").split("\n");
const tmp = mkdtempSync(join(tmpdir(), "lastmod-seed-"));
const builds = [];

for (const sha of commits) {
  const wt = join(tmp, sha.slice(0, 7));
  execFileSync("git", ["worktree", "add", "--detach", "-q", wt, sha], { cwd: repo });
  symlinkSync(join(repo, "node_modules"), join(wt, "node_modules"));
  const out = join(wt, "_out");
  try {
    execFileSync("npx", ["@11ty/eleventy", "--quiet", "--output=" + out], { cwd: wt, env: { ...process.env, NOINDEX: "0", PREVIEW: "" }, stdio: "pipe" });
    builds.push({ sha, day: git("show", "-s", "--format=%cd", "--date=format-local:%Y-%m-%d", sha), out });
  } catch (e) {
    console.log("pomijam " + sha.slice(0, 7) + ": build nie przeszedł");
  }
}

const head = builds[builds.length - 1];
const locs = [...readFileSync(join(head.out, "sitemap.xml"), "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const urls = {};
for (const loc of locs) {
  const fp = (b) => { const f = fileFor(b.out, loc); return existsSync(f) ? fingerprint(readFileSync(f, "utf8")) : null; };
  const hash = fp(head);
  let since = head.day;
  for (let i = builds.length - 1; i >= 0 && fp(builds[i]) === hash; i--) since = builds[i].day;
  urls[loc] = { hash, lastmod: since };
}
writeFileSync("lastmod-seed.json", JSON.stringify({ commit: head.sha.slice(0, 7), urls }, null, 1) + "\n");
for (const [loc, v] of Object.entries(urls)) console.log(v.lastmod, loc);

for (const sha of commits) execFileSync("git", ["worktree", "remove", "--force", join(tmp, sha.slice(0, 7))], { cwd: repo });
execFileSync("git", ["worktree", "prune"], { cwd: repo });
rmSync(tmp, { recursive: true, force: true });
