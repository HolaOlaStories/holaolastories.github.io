import { load as loadYaml } from "js-yaml";
import { readFileSync } from "node:fs";
import { updateLastmod } from "./scripts/lastmod.mjs";

export default function (eleventyConfig) {
  // Dane w YAML (odcinki, teksty stałe), te same pliki edytuje później Pages CMS.
  eleventyConfig.addDataExtension("yaml", (contents) => loadYaml(contents));

  // Strony odcinków: jedna pozycja na język i odcinek (src/_data/episodePages.yaml), do paginacji w episode.njk i ep-stub.njk.
  eleventyConfig.addGlobalData("epPageList", () => {
    const d = loadYaml(readFileSync("src/_data/episodePages.yaml", "utf8"));
    return Object.entries(d.pages).flatMap(([lang, list]) => list.map((p) => ({ lang, ...p })));
  });

  eleventyConfig.addPassthroughCopy({ "src/img": "img", "src/assets": "assets" });
  eleventyConfig.addPassthroughCopy({ "src/static": "/" });

  // Ekran startowy podglądu powstaje tylko w buildzie PREVIEW=1.
  // Plik jest w .gitignore (zostaje poza repozytorium), więc w podglądzie Eleventy nie może czytać .gitignore.
  if (process.env.PREVIEW !== "1") eleventyConfig.ignores.add("src/preview-root.njk");
  else eleventyConfig.setUseGitIgnore(false);
  // 404 i mapa strony tylko w prawdziwej stronie, nie w prywatnym podglądzie.
  if (process.env.PREVIEW === "1") { eleventyConfig.ignores.add("src/404.njk"); eleventyConfig.ignores.add("src/sitemap.njk"); }
  // lastmod w mapie strony = dzień zmiany treści strony, nie dzień budowania (scripts/lastmod.mjs).
  else eleventyConfig.on("eleventy.after", async ({ dir, directories }) => updateLastmod(directories?.output ?? dir.output));

  // "21:13" -> 21
  eleventyConfig.addFilter("minutes", (d) => {
    const [m, s] = String(d).split(":").map(Number);
    return Math.round((m * 60 + (s || 0)) / 60);
  });

  // Języki, w których odcinek istnieje, poza językiem strony.
  eleventyConfig.addFilter("otherLangs", (ep, lang, langs) => langs.filter((c) => c !== lang && ep[c]));

  // Języki, które mają stronę świąteczną (christmas.yaml, pages).
  eleventyConfig.addFilter("withPage", (codes, pages) => codes.filter((c) => pages && pages[c]));

  // Odcinki dostępne w danym języku.
  eleventyConfig.addFilter("inLang", (episodes, lang) => episodes.filter((e) => e[lang]));

  // Ścieżki względne działają tak samo na holaolastories.com,
  // pod adresem testowym github.io/<repo>/ i w prywatnym podglądzie.
  eleventyConfig.addFilter("rel", (p, root) => (root || "") + String(p).replace(/^\//, ""));

  // Pierwsze zdanie tekstu (kropka albo hinduska danda "।").
  eleventyConfig.addFilter("firstSentence", (s) => {
    const m = /^.*?[.।](?=\s|$)/.exec(String(s));
    return m ? m[0] : String(s);
  });

  // Dane strukturalne (JSON-LD) z episodes.yaml, shows.yaml i tekstów i18n.
  // lang = kod języka strony albo pusty dla strony startowej (wtedy tylko Organization i WebSite).
  eleventyConfig.addFilter("jsonld", (lang, d) => {
    const json = JSON.stringify(jsonld(lang, d), null, 1);
    return json.replace(/</g, "\\u003c");
  });

  // Dane strukturalne strony świątecznej w danym języku (christmas.yaml).
  eleventyConfig.addFilter("jsonldSeasonal", (lang, d) => {
    const json = JSON.stringify(jsonldSeasonal(lang, d), null, 1);
    return json.replace(/</g, "\\u003c");
  });

  // Podstrony w innych językach: ścieżka po kodzie języka dla przełącznika i stopki.
  // sub: "" (strona języka), "christmas" (strona świąteczna), "edu" (fragmenty w kilku językach).
  // Gdy w danym języku takiej podstrony nie ma, link prowadzi na stronę języka.
  // sub "episode": strona tego samego odcinka (ep = { n, pages: episodePages.pages, audiobooks }).
  eleventyConfig.addFilter("subPath", (code, sub, christmas, edu, ep) => {
    if (sub === "christmas" && christmas.pages[code]) return christmas.pages[code].slug + "/";
    if (sub === "edu" && edu.pages[code]) return edu.slug + "/";
    if (sub === "episode" && ep) return epSlug(ep.pages, code, ep.n) ? epSlug(ep.pages, code, ep.n) + "/" : "";
    return "";
  });
  // Kotwica po adresie: ze strony odcinka do języka bez stron odcinków (de) na kartę tego numeru, jeśli ją ma.
  eleventyConfig.addFilter("subHash", (code, sub, ep) => {
    if (sub !== "episode" || !ep || epSlug(ep.pages, code, ep.n)) return "";
    const books = ep.audiobooks && ep.audiobooks[code];
    return books && books.some((b) => b.number === ep.n) ? "#ep" + ep.n : "";
  });

  // Adres strony odcinka n w języku lang (bez ukośników) albo "" (pages = episodePages.pages).
  eleventyConfig.addFilter("epSlug", (pages, lang, n) => epSlug(pages, lang, n));

  // Dane strukturalne strony odcinka.
  eleventyConfig.addFilter("jsonldEpisode", (lang, n, d) => JSON.stringify(jsonldEpisode(lang, n, d), null, 1).replace(/</g, "\\u003c"));

  // Element listy o danym id (odcinek z episodes.yaml, fragment z fragmenty.json).
  eleventyConfig.addFilter("byId", (list, id) => list.find((x) => x.id === id));
  eleventyConfig.addFilter("byNumber", (list, n) => list.find((x) => x.number === n));

  // Numery odcinków, które mają kartę na stronie danego języka: odcinki podcastu albo Hörbuchy (de).
  // Strona startowa przenosi #epN tylko do języka, który ma tę kartę.
  eleventyConfig.addFilter("epMap", (langs, episodes, audiobooks) =>
    Object.fromEntries(langs.map((c) => [c, (audiobooks && audiobooks[c] ? audiobooks[c] : episodes.filter((e) => e[c])).map((e) => e.number)])));

  // /edu/: odcinki, z których pochodzą fragmenty (w kolejności numerów), dostępne w języku strony.
  eleventyConfig.addFilter("eduEpisodes", (episodes, edu, lang) => {
    const used = new Set(edu.order.map((id) => edu.fragments[id].episode));
    return episodes.filter((e) => used.has(e.number) && e[lang]).sort((a, b) => a.number - b.number);
  });

  // /edu/: linki "Cały odcinek" dla odcinka n w języku nagrania code.
  eleventyConfig.addFilter("eduWhole", (n, code, d) => eduWhole(n, code, d));

  // /edu/: dane kart dla edu.js (teksty, czasy słów, linki), jako JSON w <script type="application/json">.
  eleventyConfig.addFilter("eduData", (lang, d) => JSON.stringify(eduData(lang, d)).replace(/</g, "\\u003c"));

  // Zamienia pierwsze wystąpienie każdego słowa z mapy na link (np. "Spotify", "Thalia"). Tekst jest escapowany.
  eleventyConfig.addFilter("linkWords", (text, map) => {
    let s = String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    for (const [w, href] of Object.entries(map)) {
      s = s.replace(new RegExp("(^|[^\\p{L}])(" + w + ")(?=[^\\p{L}]|$)", "u"), '$1<a href="' + href + '" target="_blank" rel="noopener">$2</a>');
    }
    return s;
  });

  // Dane strukturalne podstrony /<język>/edu/.
  eleventyConfig.addFilter("jsonldEdu", (lang, d) => JSON.stringify(jsonldEdu(lang, d), null, 1).replace(/</g, "\\u003c"));

  return {
    dir: {
      input: "src",
      output: process.env.PREVIEW === "1" ? "_preview" : "_site",
      includes: "_includes",
      data: "_data",
    },
    templateFormats: ["njk"],
    htmlTemplateEngine: "njk",
  };
}

// Język oryginału serii. Pozostałe wersje są tłumaczeniami (translationOfWork).
const ORIGINAL = "pl";
const AUTHOR = { "@type": "Person", name: "Jakub Leśniak" };
const NARRATOR = { "@type": "Person", name: "Ola Stalmach" };

// "20:35" -> "PT20M35S"
function isoDuration(d) {
  const [m, s] = String(d).split(":").map(Number);
  return "PT" + m + "M" + (s || 0) + "S";
}

function epSlug(pages, lang, n) {
  const p = pages && pages[lang] && pages[lang].find((x) => x.number === n);
  return p ? p.slug : "";
}

// Węzeł odcinka n w języku c: na stronie odcinka (adres + #episode), a bez niej na karcie strony języka (#epN).
// Ten sam @id na stronie języka i na stronie odcinka, żeby był jeden opis odcinka.
function epNode(u, c, n, episodePages) {
  const s = epSlug(episodePages && episodePages.pages, c, n);
  return s ? { id: u + "/" + c + "/" + s + "/#episode", url: u + "/" + c + "/" + s + "/" } : { id: u + "/" + c + "/#ep" + n, url: u + "/" + c + "/#ep" + n };
}

function jsonld(lang, { site, i18n, shows, episodes, audiobooks, episodePages }) {
  const u = site.url;
  const brands = site.langs.map((c) => i18n[c].brand);
  const org = {
    "@type": "Organization",
    "@id": u + "/#organization",
    name: site.name,
    alternateName: brands,
    url: u + "/",
    logo: { "@type": "ImageObject", url: u + "/img/logo-holaola-192.webp", width: 192, height: 192 },
    email: site.email,
    sameAs: site.langs.map((c) => "https://www.youtube.com/" + shows[c].youtube),
  };
  const website = {
    "@type": "WebSite",
    "@id": u + "/#website",
    url: u + "/",
    name: site.name,
    alternateName: brands,
    inLanguage: site.langs.map((c) => i18n[c].htmlLang),
    publisher: { "@id": u + "/#organization" },
  };
  const graph = [org, website];
  if (!lang) return { "@context": "https://schema.org", "@graph": graph };

  const t = i18n[lang];
  const show = shows[lang];
  const page = u + "/" + lang + "/";
  const image = { "@type": "ImageObject", url: u + "/img/og-kajo.jpg", width: 1200, height: 630 };
  const seriesRef = (c) => ({ "@type": "PodcastSeries", "@id": u + "/" + c + "/#series", name: i18n[c].series, inLanguage: i18n[c].htmlLang, url: u + "/" + c + "/" });
  const epRef = (ep, c) => { const r = epNode(u, c, ep.number, episodePages); return { "@type": "PodcastEpisode", "@id": r.id, name: ep[c].title, inLanguage: i18n[c].htmlLang, url: r.url }; };

  graph.push({
    "@type": "WebPage",
    "@id": page + "#webpage",
    url: page,
    name: t.metaTitle,
    description: t.metaDescription,
    inLanguage: t.htmlLang,
    isPartOf: { "@id": u + "/#website" },
    primaryImageOfPage: image,
    mainEntity: { "@id": page + "#series" },
  });

  const series = {
    "@type": "PodcastSeries",
    "@id": page + "#series",
    name: t.series,
    alternateName: t.metaTitle.split(" | ")[0],
    description: t.lead,
    url: page,
    inLanguage: t.htmlLang,
    image: image.url,
    genre: "Kids & Family",
    isAccessibleForFree: true,
    author: AUTHOR,
    contributor: NARRATOR,
    publisher: { "@id": u + "/#organization" },
    sameAs: [
      "https://open.spotify.com/show/" + show.spotify,
      ...(show.apple ? ["https://podcasts.apple.com/us/podcast/id" + show.apple] : []),
      "https://www.youtube.com/" + show.youtube,
    ],
  };
  if (lang === ORIGINAL) series.workTranslation = site.langs.filter((c) => c !== ORIGINAL).map(seriesRef);
  else series.translationOfWork = seriesRef(ORIGINAL);
  graph.push(series);

  for (const ep of episodes.filter((e) => e[lang])) {
    graph.push(episodeNode(lang, ep, { site, i18n, shows, episodePages }));
  }

  // Hörbuchy (de): płatne audiobooki w sklepach, nie odcinki podcastu. Bez offers (ceny ustalają sklepy).
  for (const b of (audiobooks && audiobooks[lang]) || []) {
    const node = {
      "@type": "Audiobook",
      "@id": page + "#ep" + b.number,
      url: page + "#ep" + b.number,
      name: b.title,
      description: b.summary,
      inLanguage: t.htmlLang,
      duration: isoDuration(b.duration),
      image: u + b.cover,
      author: AUTHOR,
      publisher: { "@id": u + "/#organization" },
    };
    if (b.isbn) node.isbn = b.isbn;
    Object.assign(node, {
      isAccessibleForFree: false,
      isPartOf: { "@id": page + "#series" },
      sameAs: b.stores.map((s) => s.url),
    });
    const ep = episodes.find((e) => e.number === b.number && e[ORIGINAL]);
    if (ep) node.translationOfWork = epRef(ep, ORIGINAL);
    graph.push(node);
  }
  return { "@context": "https://schema.org", "@graph": graph };
}

// Pełny węzeł PodcastEpisode odcinka ep w języku lang (strona języka i strona odcinka dają ten sam węzeł).
function episodeNode(lang, ep, { site, i18n, shows, episodePages }) {
  const u = site.url;
  const t = i18n[lang];
  const show = shows[lang];
  const page = u + "/" + lang + "/";
  const self = epNode(u, lang, ep.number, episodePages);
  const epRef = (c) => { const r = epNode(u, c, ep.number, episodePages); return { "@type": "PodcastEpisode", "@id": r.id, name: ep[c].title, inLanguage: i18n[c].htmlLang, url: r.url }; };
  {
    const v = ep[lang];
    const node = {
      "@type": "PodcastEpisode",
      "@id": self.id,
      url: self.url,
      name: v.title,
      episodeNumber: ep.number,
      description: v.summary,
      inLanguage: t.htmlLang,
      duration: isoDuration(v.duration),
    };
    if (v.published) node.datePublished = v.published;
    Object.assign(node, {
      // Bez okładki w tym języku (PL 6-10): kadr sceny z karty.
      image: u + (v.cover || ep.scene + "-400.webp"),
      isAccessibleForFree: true,
      partOfSeries: { "@id": page + "#series" },
      sameAs: [
        "https://www.youtube.com/watch?v=" + v.youtube,
        "https://open.spotify.com/episode/" + v.spotify,
        ...(show.apple ? ["https://podcasts.apple.com/us/podcast/id" + show.apple + "?i=" + v.apple] : []),
      ],
    });
    if (lang === ORIGINAL) {
      const tr = site.langs.filter((c) => c !== ORIGINAL && ep[c]).map(epRef);
      if (tr.length) node.workTranslation = tr;
    } else if (ep[ORIGINAL]) {
      node.translationOfWork = epRef(ORIGINAL);
    }
    return node;
  }
}

// Strona odcinka n w języku lang: Organization, WebSite, WebPage i pełny węzeł odcinka.
function jsonldEpisode(lang, n, d) {
  const { site, i18n, shows, episodes, episodePages } = d;
  const base = jsonld("", { site, i18n, shows, episodes: [] });
  const graph = base["@graph"];
  const u = site.url;
  const p = episodePages.pages[lang].find((x) => x.number === n);
  const ep = episodes.find((e) => e.number === n);
  const pageUrl = u + "/" + lang + "/" + p.slug + "/";
  graph.push({
    "@type": "WebPage",
    "@id": pageUrl + "#webpage",
    url: pageUrl,
    name: p.metaTitle,
    description: p.metaDescription,
    inLanguage: i18n[lang].htmlLang,
    isPartOf: { "@id": u + "/#website" },
    primaryImageOfPage: { "@type": "ImageObject", url: u + ep[lang].cover, width: 720, height: 720 },
    mainEntity: { "@id": pageUrl + "#episode" },
  });
  const node = episodeNode(lang, ep, d);
  // Na stronie odcinka seria jako odnośnik z nazwą (pełny opis serii jest na stronie języka).
  node.partOfSeries = { "@type": "PodcastSeries", "@id": u + "/" + lang + "/#series", name: i18n[lang].series, url: u + "/" + lang + "/" };
  graph.push(node);
  return base;
}

// Strona świąteczna: Organization, WebSite, WebPage i bajki jako PodcastEpisode pokazu w tym języku.
function jsonldSeasonal(lang, { site, i18n, shows, christmas }) {
  const base = jsonld("", { site, i18n, shows, episodes: [] });
  const graph = base["@graph"];
  const u = site.url;
  const t = i18n[lang];
  const show = shows[lang];
  const xp = christmas.pages[lang];
  const pageUrl = (c) => u + "/" + c + "/" + christmas.pages[c].slug + "/";
  const page = pageUrl(lang);
  const eps = christmas.episodes.filter((e) => e[lang]);
  const epRef = (ep, c) => ({ "@type": "PodcastEpisode", "@id": pageUrl(c) + "#" + ep.id, name: ep[c].title, inLanguage: i18n[c].htmlLang, url: pageUrl(c) + "#" + ep.id });

  graph.push({
    "@type": "WebPage",
    "@id": page + "#webpage",
    url: page,
    name: xp.metaTitle,
    description: xp.metaDescription,
    inLanguage: t.htmlLang,
    isPartOf: { "@id": u + "/#website" },
    primaryImageOfPage: { "@type": "ImageObject", url: u + xp.image, width: 1200, height: 630 },
    mainEntity: eps.length ? { "@id": page + "#" + eps[0].id } : undefined,
  });

  for (const ep of eps) {
    const v = ep[lang];
    const node = {
      "@type": "PodcastEpisode",
      "@id": page + "#" + ep.id,
      url: page + "#" + ep.id,
      name: v.title,
      description: v.summary,
      inLanguage: t.htmlLang,
      duration: isoDuration(v.duration),
    };
    if (v.published) node.datePublished = v.published;
    Object.assign(node, {
      image: u + v.cover,
      isAccessibleForFree: true,
      partOfSeries: { "@type": "PodcastSeries", "@id": u + "/" + lang + "/#series", name: t.series, url: u + "/" + lang + "/" },
      sameAs: [
        // Tylko adresy samego odcinka. Przed premierą (puste pola) nic nie trafia do sameAs.
        ...(v.youtube ? ["https://www.youtube.com/watch?v=" + v.youtube] : []),
        ...(v.spotify ? ["https://open.spotify.com/episode/" + v.spotify] : []),
        // Apple tylko z numerem odcinka: sameAs ma wskazywać ten sam odcinek, nie cały pokaz (uwaga Codex 20.11).
        ...(v.apple ? ["https://podcasts.apple.com/us/podcast/id" + show.apple + "?i=" + v.apple] : []),
      ],
    });
    if (!node.sameAs.length) delete node.sameAs;
    const others = site.langs.filter((c) => c !== lang && ep[c] && christmas.pages[c]);
    if (lang === ORIGINAL) {
      if (others.length) node.workTranslation = others.map((c) => epRef(ep, c));
    } else if (ep[ORIGINAL] && christmas.pages[ORIGINAL]) {
      node.translationOfWork = epRef(ep, ORIGINAL);
    }
    graph.push(node);
  }
  return base;
}

// ---------- Podstrona /<język>/edu/: fragmenty bajek w kilku językach ----------
// Teksty strony i karty: src/_data/edu.yaml. Teksty bajki, czasy słów i długości nagrań: src/_data/fragmenty.json.

// Linki "Cały odcinek" odcinka n w języku code, jako pary [napis, adres].
// Niemiecki: odcinki są audiobookami (Hörbuch) w Spotify; Folge, której jeszcze nie ma, prowadzi do fallbackFolge.
function eduWhole(n, code, { edu, episodes, shows }) {
  if (code === "de") {
    // Bez niemieckiej Folge n: zdanie bez linku (href null) i link do Folge 1, żeby "Cały odcinek" nie udawał odcinka n.
    if (edu.german.spotify[n]) return [[edu.german.label.replace("{n}", n), edu.german.spotify[n]]];
    const f = edu.german.fallbackFolge;
    return [[edu.german.missing.replace("{n}", n), null], [edu.german.label.replace("{n}", f), edu.german.spotify[f]]];
  }
  const ep = episodes.find((e) => e.number === n);
  const v = ep && ep[code];
  if (!v) return [];
  const show = shows[code];
  return [
    ["YouTube", "https://www.youtube.com/watch?v=" + v.youtube],
    ["Spotify", "https://open.spotify.com/episode/" + v.spotify],
    ...(show.apple ? [["Apple Podcasts", "https://podcasts.apple.com/us/podcast/id" + show.apple + "?i=" + v.apple]] : []),
  ];
}

function eduData(lang, d) {
  const { edu, fragmenty } = d;
  const page = edu.pages[lang];
  const clips = {};
  const eps = [];
  for (const id of edu.order) {
    const f = fragmenty.fragments.find((x) => x.id === id);
    const ep = edu.fragments[id].episode;
    if (!eps.includes(ep)) eps.push(ep);
    const t = {};
    for (const l of edu.audioLangs) {
      const a = f.audio[l];
      t[l] = { w: a.words.map((x) => x.w), s: a.words.map((x) => x.s) };
    }
    clips[id] = { ep, cue: f.cue_od_okrzyku_s || null, t };
  }
  const whole = {};
  for (const n of eps.sort((a, b) => a - b)) {
    whole[n] = {};
    for (const l of edu.audioLangs) whole[n][l] = eduWhole(n, l, d);
  }
  return {
    lang,
    lead: fragmenty.highlight_lead_s,
    langs: edu.audioLangs,
    names: edu.audioLangNames,
    second: edu.secondDefault[lang],
    seq: page.seq,
    error: page.audioError,
    clips,
    whole,
  };
}

// 4.24 -> "PT4.24S"
function isoSeconds(s) {
  return "PT" + Math.round(s * 100) / 100 + "S";
}

// Organization, WebSite, WebPage i fragmenty jako AudioObject (nagranie w języku strony, z tekstem).
function jsonldEdu(lang, d) {
  const { site, i18n, shows, edu, fragmenty, audiobooks } = d;
  const base = jsonld("", { site, i18n, shows, episodes: [] });
  const books = (audiobooks && audiobooks[lang]) || null;
  const graph = base["@graph"];
  const u = site.url;
  const t = i18n[lang];
  const page = edu.pages[lang];
  const pageUrl = u + "/" + lang + "/" + edu.slug + "/";
  graph.push({
    "@type": "WebPage",
    "@id": pageUrl + "#webpage",
    url: pageUrl,
    name: page.metaTitle,
    description: page.metaDescription,
    inLanguage: t.htmlLang,
    isPartOf: { "@id": u + "/#website" },
    primaryImageOfPage: { "@type": "ImageObject", url: u + "/img/og-kajo.jpg", width: 1200, height: 630 },
    hasPart: edu.order.map((id) => ({ "@id": pageUrl + "#" + id })),
  });
  for (const id of edu.order) {
    const f = fragmenty.fragments.find((x) => x.id === id);
    const a = f.audio[lang];
    const n = edu.fragments[id].episode;
    const ep = u + "/" + lang + "/#ep" + n;
    // de: na /de/ są Hörbuchy (Folge 1-4); fragment z odcinka, którego tam nie ma, nie dostaje isPartOf.
    const pe = epNode(u, lang, n, d.episodePages);
    const part = books ? (books.some((b) => b.number === n) ? { "@type": "Audiobook", "@id": ep, url: ep } : undefined) : { "@type": "PodcastEpisode", "@id": pe.id, url: pe.url };
    graph.push({
      "@type": "AudioObject",
      "@id": pageUrl + "#" + id,
      name: edu.fragments[id].title[lang],
      contentUrl: u + "/assets/audio/fragmenty/" + a.file,
      encodingFormat: "audio/mpeg",
      duration: isoSeconds(a.duration_s),
      inLanguage: t.htmlLang,
      transcript: f.text[lang],
      isPartOf: part,
    });
  }
  return base;
}
