// lastmod w sitemap.xml = dzień, w którym zmieniła się treść strony, a nie dzień budowania.
//
// Po każdym buildzie (eleventy.after) liczymy "odcisk" treści każdej strony z mapy:
// tytuł, opis, canonical, dane strukturalne, widoczny tekst, adresy linków i obrazków.
// Zmiany samego wyglądu (klasy, srcset, CSS, JS, aria) nie zmieniają odcisku.
// Odciski i daty z poprzedniego wdrożenia leżą na stronie: /lastmod.json.
// Strona z tym samym odciskiem zachowuje datę, strona ze zmienioną treścią dostaje dzisiejszą (czas warszawski).
// Lista adresów ze zmienioną treścią trafia do /lastmod.json jako "changed", skąd bierze ją krok IndexNow w workflow.
//
// Gdy /lastmod.json jeszcze nie istnieje (pierwsze wdrożenie), daty biorą się z lastmod-seed.json
// (policzone z historii repozytorium skryptem scripts/lastmod-seed.mjs), a IndexNow dostaje wszystkie adresy.
// Gdy coś się nie uda, lastmod znika z mapy (lepiej bez daty niż z dniem budowania).
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const SITE = "https://holaolastories.com";

export function fingerprint(html) {
  const pick = (re) => (html.match(re) || [, ""])[1];
  const head = [
    pick(/<title>([\s\S]*?)<\/title>/),
    pick(/<meta name="description" content="([^"]*)"/),
    pick(/<link rel="canonical" href="([^"]*)"/),
    ...[...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1].trim()),
  ];
  let body = pick(/<body[^>]*>([\s\S]*)<\/body>/);
  body = body.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<style[\s\S]*?<\/style>/g, " ");
  const links = [...body.matchAll(/<a\b[^>]*?\shref="([^"]*)"/g)].map((m) => m[1]);
  const imgs = [...body.matchAll(/<img\b[^>]*?\ssrc="([^"]*)"/g)].map((m) => m[1]);
  const text = body.replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ").trim();
  return createHash("sha256").update(JSON.stringify({ head, links, imgs, text })).digest("hex").slice(0, 20);
}

// Adres z mapy -> plik w katalogu wyjściowym.
export const fileFor = (out, loc) => join(out, loc.slice(SITE.length).replace(/^\//, ""), "index.html");

export const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" }).format(new Date());

async function previousState() {
  const url = process.env.LASTMOD_STATE_URL;
  if (url) {
    let err;
    for (let i = 0; i < 3; i++) {
      try {
        const r = await fetch(url + "?t=" + Date.now(), { signal: AbortSignal.timeout(15000), cache: "no-store" });
        if (r.ok) return { urls: (await r.json()).urls, source: url, firstRun: false };
        if (r.status === 404) {
          console.log("[lastmod] brak " + url + ", pierwsze wdrożenie: daty z lastmod-seed.json, IndexNow dostaje wszystkie adresy");
          return { ...seed(), firstRun: true };
        }
        err = new Error("HTTP " + r.status);
      } catch (e) { err = e; }
      await new Promise((r) => setTimeout(r, 5000));
    }
    // Bez poprzedniego stanu nie wiadomo, co się zmieniło: przerywamy, mapa zostanie bez lastmod.
    throw new Error("nie udało się pobrać " + url + ": " + err.message);
  }
  return { ...seed(), firstRun: false };
}

function seed() {
  const f = "lastmod-seed.json";
  return { urls: existsSync(f) ? JSON.parse(readFileSync(f, "utf8")).urls : {}, source: f };
}

export async function updateLastmod(out) {
  const mapFile = join(out, "sitemap.xml");
  if (!existsSync(mapFile)) return;
  let xml = readFileSync(mapFile, "utf8");
  try {
    const prev = await previousState();
    const day = today();
    const state = {};
    const changed = [];
    xml = xml.replace(/<url>([\s\S]*?)<\/url>/g, (block, inner) => {
      const loc = inner.match(/<loc>([^<]+)<\/loc>/)[1];
      const hash = fingerprint(readFileSync(fileFor(out, loc), "utf8"));
      const p = prev.urls[loc];
      const same = p && p.hash === hash;
      state[loc] = { hash, lastmod: same ? p.lastmod : day };
      if (!same || prev.firstRun) changed.push(loc);
      return block.replace(/<lastmod>[^<]*<\/lastmod>/, "<lastmod>" + state[loc].lastmod + "</lastmod>");
    });
    writeFileSync(mapFile, xml);
    writeFileSync(join(out, "lastmod.json"), JSON.stringify({ changed, urls: state }, null, 1) + "\n");
    console.log(`[lastmod] ${Object.keys(state).length} adresów, zmienione: ${changed.length} (poprzedni stan: ${prev.source})`);
  } catch (e) {
    writeFileSync(mapFile, xml.replace(/\s*<lastmod>[^<]*<\/lastmod>/g, ""));
    console.log("[lastmod] " + e.message + ". Mapa strony bez lastmod, IndexNow pominięty.");
  }
}
