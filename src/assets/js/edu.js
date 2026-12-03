// HolaOla Stories: karty fragmentów na /<język>/edu/. Ładowany tylko na tej podstronie.
// Jeden wspólny element audio (preload none): nic się nie pobiera przed pierwszym dotknięciem.
// Bez zapytań do innych serwerów. Dane kart: <script id="edu-data"> (z src/_data/fragmenty.json i edu.yaml).
(function () {
  var dataEl = document.getElementById("edu-data");
  var main = document.querySelector("main.edu");
  if (!dataEl || !main) return;
  var D = JSON.parse(dataEl.textContent);
  var BASE = main.getAttribute("data-audio");
  var PAGE = D.lang;
  var LEAD = typeof D.lead === "number" ? D.lead : 0.25; // podświetlenie wyprzedza głos (Jakub, 30.11)
  var GAP = 600; // przerwa między językami w "Po kolei", ms
  var KEY = "hoEduSecond"; // drugi język "Po kolei", obok hoLang

  var second = D.second;
  try {
    var saved = localStorage.getItem(KEY);
    if (saved && saved !== PAGE && D.langs.indexOf(saved) >= 0) second = saved;
  } catch (e) {}

  var audio = new Audio();
  audio.preload = "none";

  var cards = [];       // { el, id, btns, seq, starts, text, alert, links }
  var cur = null;       // { card, l, seq, queue, paras, from }
  var timer = null, raf = null, lit = null;
  var lastLang = {};    // ostatnio wybrany język na karcie (start "od okrzyku")
  var startMode = {};   // karta pytona: "start" albo "cue", wybór zostaje do zmiany (Jakub, 1.12)

  // Sekunda startu w języku l: przy wybranym "Od okrzyku" miejsce okrzyku w tym języku, inaczej początek.
  function fromFor(card, l) {
    var cue = D.clips[card.id].cue;
    return startMode[card.id] === "cue" && cue && cue[l] ? cue[l] : 0;
  }

  function seqLabel(l) { return D.seq.replace("{lang}", D.names[l]); }

  function setSecond(l) {
    if (l === PAGE || l === second) return;
    second = l;
    try { localStorage.setItem(KEY, l); } catch (e) {}
    cards.forEach(function (c) { c.seq.textContent = seqLabel(second); });
  }

  // Tekst karty: akapit na język, każde słowo osobnym elementem. Zwraca { język: { p, spans } }.
  function render(card, langs, now) {
    var out = {};
    card.text.textContent = "";
    langs.forEach(function (l) {
      var data = D.clips[card.id].t[l];
      var p = document.createElement("p");
      p.className = "clip__p" + (langs.length > 1 && l === now ? " now" : "");
      p.lang = l;
      var name = document.createElement("span");
      name.className = "clip__lname";
      name.textContent = D.names[l];
      p.appendChild(name);
      var spans = [];
      data.w.forEach(function (w, i) {
        if (i) p.appendChild(document.createTextNode(" "));
        var s = document.createElement("span");
        s.className = "w";
        s.textContent = w;
        p.appendChild(s);
        spans.push(s);
      });
      card.text.appendChild(p);
      out[l] = { p: p, spans: spans };
    });
    return out;
  }

  function setNow(paras, l) {
    Object.keys(paras).forEach(function (k) {
      paras[k].p.classList.toggle("now", Object.keys(paras).length > 1 && k === l);
    });
  }

  // "Cały odcinek" dla języka, którego tekst właśnie widać.
  function setLinks(card, l) {
    var list = (D.whole[D.clips[card.id].ep] || {})[l] || [];
    card.links.textContent = "";
    card.links.lang = l;
    list.forEach(function (x) {
      var a = document.createElement(x[1] ? "a" : "span");
      if (x[1]) {
        a.href = x[1];
        a.target = "_blank";
        a.rel = "noopener";
      }
      a.textContent = x[0];
      card.links.appendChild(a);
    });
  }

  function mark() {
    cards.forEach(function (c) {
      var here = cur && cur.card === c;
      c.btns.forEach(function (b) {
        b.setAttribute("aria-pressed", String(!!(here && !cur.seq && b.getAttribute("data-l") === cur.l)));
      });
      c.seq.setAttribute("aria-pressed", String(!!(here && cur.seq)));
    });
  }

  function unlight() {
    if (lit) lit.classList.remove("on");
    lit = null;
    if (raf) cancelAnimationFrame(raf);
    raf = null;
  }

  // Co klatkę: podświetlone ostatnie słowo, które zaczęło się przed currentTime + LEAD.
  function tick() {
    raf = null;
    if (!cur) return;
    // Start od wskazanej sekundy: dopóki odtwarzacz tam nie doszedł, nic nie podświetlać
    // (inaczej na chwilę błyska pierwsze słowo sceny; uwaga Codex 30.11).
    if (cur.from && audio.currentTime < cur.from - 0.1) {
      if (lit) lit.classList.remove("on");
      lit = null;
      if (!audio.paused) raf = requestAnimationFrame(tick);
      return;
    }
    var starts = D.clips[cur.card.id].t[cur.l].s;
    var spans = cur.paras[cur.l].spans;
    var t = audio.currentTime + LEAD, k = -1;
    for (var i = 0; i < starts.length; i++) { if (starts[i] <= t) k = i; else break; }
    var el = k >= 0 ? spans[k] : null;
    if (el !== lit) {
      if (lit) lit.classList.remove("on");
      if (el) el.classList.add("on");
      lit = el;
    }
    if (!audio.paused) raf = requestAnimationFrame(tick);
  }

  function hideAlert() {
    cards.forEach(function (c) { c.alert.textContent = ""; c.el.classList.remove("clip--error"); });
  }

  function stop() {
    clearTimeout(timer);
    timer = null;
    audio.pause();
    unlight();
    cur = null;
    mark();
  }

  // Start nagrania. from > 0: start w danej sekundzie (adres pliku z #t= dla Safari i Chrome, plus zapas po metadanych).
  function start(card, l, from, seq, queue, paras) {
    clearTimeout(timer);
    timer = null;
    unlight();
    hideAlert();
    cur = { card: card, l: l, seq: seq, queue: queue || [], paras: paras, from: from || 0 };
    var src = BASE + card.id + "-" + l + ".mp3";
    audio.src = from ? src + "#t=" + from : src;
    if (from) {
      audio.addEventListener("loadedmetadata", function fix() {
        if (audio.currentTime < from - 0.3) { try { audio.currentTime = from; } catch (e) {} }
      }, { once: true });
    }
    var p = audio.play();
    if (p && p.catch) p.catch(function (err) {
      if (err && err.name === "NotAllowedError") { stop(); return; }
      if (err && err.name === "AbortError") return; // przerwane przez następne dotknięcie
      fail();
    });
    mark();
  }

  function fail() {
    var c = cur && cur.card;
    stop();
    if (c) { c.alert.textContent = D.error; c.el.classList.add("clip--error"); }
  }

  audio.addEventListener("play", function () { if (!raf) raf = requestAnimationFrame(tick); });
  audio.addEventListener("pause", function () { if (raf) cancelAnimationFrame(raf); raf = null; });
  // Po przeskoku na miejsce startu od razu właściwe słowo, bez czekania na następną klatkę.
  audio.addEventListener("seeked", function () { if (!cur) return; if (raf) cancelAnimationFrame(raf); tick(); });
  audio.addEventListener("error", function () { if (cur) fail(); });
  audio.addEventListener("ended", function () {
    unlight();
    if (cur && cur.seq && cur.queue.length) {
      var c = cur, next = c.queue.shift();
      timer = setTimeout(function () {
        setNow(c.paras, next);
        setLinks(c.card, next);
        start(c.card, next, fromFor(c.card, next), true, c.queue, c.paras);
      }, GAP);
      return;
    }
    cur = null;
    mark();
  });

  document.querySelectorAll("article.clip").forEach(function (el) {
    var card = {
      el: el,
      id: el.id,
      btns: Array.prototype.slice.call(el.querySelectorAll(".clip__btn")),
      seq: el.querySelector(".clip__seq"),
      text: el.querySelector(".clip__text"),
      alert: el.querySelector(".clip__alert"),
      links: el.querySelector(".clip__links"),
    };
    if (!D.clips[card.id] || !card.seq || !card.text) return;
    cards.push(card);
    card.seq.textContent = seqLabel(second);

    card.btns.forEach(function (b) {
      b.addEventListener("click", function () {
        var l = b.getAttribute("data-l");
        if (cur && cur.card === card && !cur.seq && cur.l === l && !audio.paused) { stop(); return; }
        if (l !== PAGE) setSecond(l);
        lastLang[card.id] = l;
        var paras = render(card, [l], l);
        setLinks(card, l);
        start(card, l, fromFor(card, l), false, [], paras);
      });
    });

    card.seq.addEventListener("click", function () {
      if (cur && cur.card === card && cur.seq) { stop(); return; }
      var paras = render(card, [PAGE, second], PAGE);
      setLinks(card, PAGE);
      start(card, PAGE, fromFor(card, PAGE), true, [second], paras);
    });

    var starts = Array.prototype.slice.call(el.querySelectorAll(".clip__start"));
    starts.forEach(function (b) {
      b.addEventListener("click", function () {
        startMode[card.id] = b.getAttribute("data-from");
        starts.forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
        var l = lastLang[card.id] || PAGE;
        var paras = render(card, [l], l);
        setLinks(card, l);
        start(card, l, fromFor(card, l), false, [], paras);
      });
    });
  });
})();
