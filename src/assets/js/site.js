// HolaOla Stories: jedyny skrypt strony. Bez zapytań do innych serwerów.
(function () {
  var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Karta najbliżej nagłówka (ta, którą gość właśnie ogląda). Brak, gdy na ekranie nie ma żadnej karty.
  function currentEpisode() {
    var top = document.querySelector(".top");
    var line = top ? top.getBoundingClientRect().bottom : 0;
    var best = null, bestDist = Infinity;
    // Na samej górze strony (gość jeszcze nie przewijał) bez kotwicy, chyba że weszedł z kotwicą karty.
    if (window.scrollY < 8) {
      var h = location.hash.slice(1), el = h && document.getElementById(h);
      return el && el.matches("article.ep[id^='ep'], article.clip[id]") ? el : null;
    }
    // Karty odcinków serii (#ep1...#ep5) i karty fragmentów na /edu/ (#hugo, #pyton...): kotwice są takie same
    // we wszystkich językach. Karta bajki świątecznej nie daje kotwicy w innym języku.
    document.querySelectorAll("article.ep[id^='ep'], article.clip[id]").forEach(function (el) {
      if (el.classList.contains("ep") && !/^ep\d+$/.test(el.id)) return;
      var r = el.getBoundingClientRect();
      if (r.bottom <= line + 48 || r.top >= window.innerHeight) return;
      var dist = Math.abs(r.top - line);
      // Dwie karty w jednym rzędzie mają tę samą odległość: wtedy wygrywa karta z adresu (#ep3).
      if (dist < bestDist || (dist === bestDist && location.hash === "#" + el.id)) { best = el; bestDist = dist; }
    });
    return best;
  }

  // Przełącznik języka: zapamiętuje wybór (dla strony startowej) i przenosi do tego samego odcinka.
  // Link, który już ma kotwicę (ze strony odcinka na /de/#ep1), zachowuje ją, gdy na ekranie nie ma karty.
  document.querySelectorAll("[data-lang-link]").forEach(function (a) {
    var href = a.getAttribute("href");
    a.addEventListener("click", function () {
      try { localStorage.setItem("hoLang", a.getAttribute("data-lang-link")); } catch (e) {}
      var ep = currentEpisode();
      a.setAttribute("href", ep ? href.split("#")[0] + "#" + ep.id : href);
    });
  });

  // Wejście z linku na konkretny odcinek (#ep3): rozwiń wersje w innych językach.
  // Gdy takiego odcinka na stronie nie ma (#ep9), krótki komunikat nad listą odcinków.
  var missing = document.getElementById("ep-missing");
  function openTarget() {
    var m = /^#ep(\d+)$/.exec(location.hash);
    var el = m && document.getElementById("ep" + m[1]);
    var d = el && el.querySelector("details");
    if (d) d.open = true;
    if (!missing) return;
    if (m && !el) {
      missing.textContent = missing.getAttribute("data-text").replace("{n}", m[1]);
      missing.hidden = false;
      missing.scrollIntoView();
    } else {
      missing.hidden = true;
    }
  }
  openTarget();
  window.addEventListener("hashchange", openTarget);

  // Przycisk "Posłuchaj" w otwarciu: płynne przewinięcie do odcinka 1 (tylko ten przycisk).
  // Wejścia z linków (#ep3) przewijają od razu, bez animacji.
  document.querySelectorAll(".hero a[href^='#ep']").forEach(function (a) {
    a.addEventListener("click", function () {
      if (reduced) return;
      var html = document.documentElement;
      html.style.scrollBehavior = "smooth";
      setTimeout(function () { html.style.scrollBehavior = ""; }, 1000);
    });
  });

  // Kopiowanie (adres e-mail, adres feedu dla Yoto na /en/). Bez dostępu do schowka: zaznacza tekst do skopiowania.
  document.querySelectorAll("button.copy[data-copy]").forEach(function (btn) {
    var label = btn.textContent;
    btn.addEventListener("click", function () {
      var text = btn.getAttribute("data-copy");
      var done = function () {
        btn.textContent = btn.getAttribute("data-done");
        setTimeout(function () { btn.textContent = label; }, 2000);
      };
      var fallback = function () {
        var el = document.getElementById(btn.getAttribute("data-target") || "mail");
        if (!el) return;
        if (el.select) { el.focus(); el.select(); return; }
        var r = document.createRange();
        r.selectNodeContents(el);
        var s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
      };
      try {
        navigator.clipboard.writeText(text).then(done, fallback);
      } catch (e) { fallback(); }
    });
  });
})();
