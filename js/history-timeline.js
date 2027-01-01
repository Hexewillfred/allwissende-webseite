/* Interaktive Weltgeschichts-Zeitleiste + Epochen-Filter für geschichte.html.
   100 % statisch, keine externen Abhängigkeiten. */
(function () {
  "use strict";

  var EPOCHS = {
    antike: "Antike & frühe Hochkulturen",
    mittelalter: "Mittelalter & Frühe Neuzeit",
    moderne: "Moderne & Zeitgeschichte",
    laengsschnitt: "Längsschnitte & Weltkulturen"
  };

  /* Stückweise lineare Skala: [Jahr, Position 0..1]. Jahre v. Chr. negativ.
     Die Antike wird gestaucht, die dichten Jahrzehnte 1900–2000 gedehnt. */
  var SCALE = [
    [-4000, 0],
    [-2000, 0.14],
    [-500, 0.245],
    [500, 0.35],
    [1400, 0.47],
    [1750, 0.545],
    [1900, 0.62],
    [1950, 0.745],
    [2000, 0.92],
    [2030, 1]
  ];

  var TOPICS = {
    "urgeschichte": { epoch: "antike", period: "ca. 2,6 Mio.–3000 v. Chr. (reicht weit vor den Beginn der Skala bei 4000 v. Chr. zurück)", start: -4000, end: -3000,
      desc: "Von der Menschwerdung und den ersten Steinwerkzeugen über Neandertaler, Homo sapiens und die Höhlenkunst bis zur Neolithischen Revolution, zur Kupferzeit und zu den frühen Hochkulturen." },
    aegypten: { epoch: "antike", period: "ca. 4000–30 v. Chr.", start: -4000, end: -30,
      desc: "Drei Jahrtausende am Nil: von Prädynastik und Pyramiden über das Neue Reich bis zu Spätzeit und Ptolemäern." },
    griechenland: { epoch: "antike", period: "ca. 2000–30 v. Chr.", start: -2000, end: -30,
      desc: "Von den Minoern und Mykenern über Polis, Demokratie und Perserkriege bis zu Alexander und dem Hellenismus." },
    rom: { epoch: "antike", period: "ca. 753 v. Chr. – 1453 n. Chr.", start: -753, end: 1453,
      desc: "Von der Tiberstadt über Republik und Kaiserzeit bis zum Ende Westroms 476 und dem Fall Konstantinopels 1453." },
    mittelalter: { epoch: "mittelalter", period: "ca. 500–1500", start: 500, end: 1500,
      desc: "Frankenreich, Feudalismus, Investiturstreit, Kreuzzüge, Hanse, Pest und der Weg in die Neuzeit." },
    renaissance: { epoch: "mittelalter", period: "ca. 1400–1648", start: 1400, end: 1648,
      desc: "Humanismus, Renaissancekunst, Buchdruck, Reformation, Gegenreformation und Dreißigjähriger Krieg." },
    entdeckungen: { epoch: "mittelalter", period: "ca. 1415–1700", start: 1415, end: 1700,
      desc: "Portugals Seeweg nach Indien, Kolumbus, Weltumsegelung, Konquista, Kolonialreiche und Dreieckshandel." },
    revolution: { epoch: "mittelalter", period: "1789–1815", start: 1789, end: 1815,
      desc: "Bastillesturm, Menschenrechte, Republik und Terror, Napoleon, Waterloo und Wiener Kongress." },
    "russland-zarenreich": { epoch: "moderne", period: "862–1917", start: 862, end: 1917,
      desc: "Von der Kiewer Rus und der Taufe 988 über die Mongolenherrschaft und den Aufstieg Moskaus bis zum Zarenreich, den Reformen und dem Ende der Monarchie 1917." },
    industrie: { epoch: "moderne", period: "ca. 1760–1914", start: 1760, end: 1914,
      desc: "Dampfkraft, Fabriken, Eisenbahnen und die zweite industrielle Welle verändern Arbeit und Gesellschaft." },
    wk1: { epoch: "moderne", period: "1914–1918", start: 1914, end: 1918,
      desc: "Julikrise, Stellungskrieg an der Westfront, globale Fronten, Wendejahr 1917 und das Kriegsende 1918." },
    wk2: { epoch: "moderne", period: "1939–1945", start: 1939, end: 1945,
      desc: "NS-Expansion, Weltkrieg in Europa und im Pazifik, Holocaust, Widerstand und die Neuordnung nach 1945." },
    kk: { epoch: "moderne", period: "1945–1991", start: 1945, end: 1991,
      desc: "Blockbildung, Wettrüsten und Kubakrise, Stellvertreterkriege, Mauerfall 1989 und das Ende der UdSSR 1991." },
    "persisches-reich": { epoch: "antike", period: "550 v. Chr.–651", start: -550, end: 651,
      desc: "Von Kyros dem Großen und den Achämeniden über die Perserkriege und Alexander bis zum Ende der Sasaniden 651." },
    mesopotamien: { epoch: "antike", period: "ca. 3500–539 v. Chr.", start: -3500, end: -539,
      desc: "Sumerische Stadtstaaten, Keilschrift, Sargon von Akkad, Hammurapis Codex, Assyrer und Babylon im Zweistromland." },
    maya: { epoch: "antike", period: "ca. 2000 v. Chr.–1533", start: -2000, end: 1533,
      desc: "Maya-Stadtstaaten, Tenochtitlan der Azteken, das Inkareich Tawantinsuyu und die spanische Conquista." },
    china: { epoch: "antike", period: "ca. 1600 v. Chr.–1644", start: -1600, end: 1644,
      desc: "Von Shang und Zhou über Qin und Han bis Tang, Song und Ming: Philosophie, Kaiserreich, Erfindungen und Seidenstraße." },
    wikinger: { epoch: "mittelalter", period: "ca. 793–1066", start: 793, end: 1066,
      desc: "Langschiffe und Raubzüge, Fernhandel auf dem Ostweg, Fahrten über den Nordatlantik und die Reiche des Nordens." },
    "kreuzzuege": { epoch: "mittelalter", period: "1095–1291", start: 1095, end: 1291,
      desc: "Glaubenskrieg, Pilgerfahrt und Begegnung zwischen Orient und Okzident: vom Aufruf in Clermont 1095 über die Kreuzfahrerstaaten und Saladin bis zum Fall Akkons 1291." },
    mongolen: { epoch: "mittelalter", period: "1206–1368", start: 1206, end: 1368,
      desc: "Dschingis Khan eint die Steppe, Eroberung Eurasiens, Teilkhanate, Kublai Khan und die Pax Mongolica." },
    habsburger: { epoch: "mittelalter", period: "1273–1918", start: 1273, end: 1918,
      desc: "Aufstieg durch Heiratspolitik, Karl V. und das Weltreich, Maria Theresia, Wiener Kongress und das Ende 1918." },
    osmanen: { epoch: "mittelalter", period: "1299–1922", start: 1299, end: 1922,
      desc: "Aufstieg in Anatolien, Konstantinopel 1453, Süleyman, Millet-System, Belagerungen Wiens, Tanzimat und Zerfall." },
    usa: { epoch: "moderne", period: "1775–1918", start: 1775, end: 1918,
      desc: "Unabhängigkeitskrieg und Verfassung, Westexpansion, Sklaverei und Bürgerkrieg, Gilded Age und Aufstieg zur Weltmacht." },
    kolonialismus: { epoch: "moderne", period: "ca. 1800–1975", start: 1800, end: 1975,
      desc: "Hochimperialismus und Wettlauf um Afrika, koloniale Herrschaft und Widerstand, Indien, Bandung und die Unabhängigkeit Afrikas." },
    welt1990: { epoch: "moderne", period: "1990–heute", start: 1990, end: 2026,
      desc: "Wiedervereinigung und Ende der Sowjetunion, Globalisierung, digitale Revolution und KI, Klimakrise, Pandemie und multipolare Welt." },
    nahostkonflikt: { epoch: "moderne", period: "1917–heute", start: 1917, end: 2026,
      desc: "Von der Balfour-Erklärung und Mandatszeit über Staatsgründung, Nakba, Kriege und Oslo-Prozess bis zur Gegenwart und den sechs Kernfragen." },
    "islamische-welt": { epoch: "mittelalter", period: "622–1258", start: 622, end: 1258,
      desc: "Von der Hidschra über rechtgeleitete Kalifen, Umayyaden und Abbasiden bis zum Goldenen Zeitalter und zum Fall Bagdads 1258." },
    byzanz: { epoch: "mittelalter", period: "330–1453", start: 330, end: 1453,
      desc: "Das Oströmische Reich von der Einweihung Konstantinopels 330 über Justinian und Theodora bis zum Fall Konstantinopels 1453." },
    "afrikanische-reiche": { epoch: "laengsschnitt", period: "ca. 100–1900", start: 100, end: 1900,
      desc: "Staaten, Handelsnetze und Kulturen eines Kontinents: von Kusch und Aksum über Ghana, Mali und Songhai, die Swahili-Küste und Groß-Simbabwe bis zu Kongo, Benin, Zulu und Adua." },
    indien: { epoch: "laengsschnitt", period: "ca. 2600 v. Chr.–1947", start: -2600, end: 1947,
      desc: "Von den Städten der Induskultur über Veden, Buddha, Maurya und Gupta bis zu Sultanat, Mogulreich, britischer Herrschaft und der Unabhängigkeit 1947." },
    japan: { epoch: "laengsschnitt", period: "Frühzeit (ab ca. 14.000 v. Chr.) bis 21. Jahrhundert", start: -4000, end: 2026,
      desc: "Längsschnitt von Jōmon und Heian über Samurai und Edo-Zeit bis zu Meiji, Krieg, Nachkriegswunder und Gegenwart." },
    piraterie: { epoch: "laengsschnitt", period: "Antike (ab ca. 1200 v. Chr.) bis 21. Jahrhundert", start: -1200, end: 2026,
      desc: "Längsschnitt von den antiken Kilikiern über Wikinger und Korsaren und das Goldene Zeitalter der Karibik bis zur modernen Piraterie." }
  };

  function pos(year) {
    if (year <= SCALE[0][0]) return 0;
    for (var i = 1; i < SCALE.length; i++) {
      if (year <= SCALE[i][0]) {
        var a = SCALE[i - 1], b = SCALE[i];
        return a[1] + (b[1] - a[1]) * (year - a[0]) / (b[0] - a[0]);
      }
    }
    return 1;
  }

  function init() {
    var root = document.querySelector("[data-hist-timeline]");
    if (root) initTimeline(root);
    initFilters();
  }

  function initTimeline(root) {
    var bars = Array.prototype.slice.call(root.querySelectorAll(".hist-tl-bar"));
    var preview = root.querySelector("[data-hist-preview]");
    var canvas = root.querySelector(".hist-tl-canvas");
    if (!preview || !bars.length) return;

    var elEpoch = preview.querySelector(".hist-tl-preview-epoch");
    var elTitle = preview.querySelector(".hist-tl-preview-title");
    var elPeriod = preview.querySelector(".hist-tl-preview-period");
    var elDesc = preview.querySelector(".hist-tl-preview-desc");
    var elLink = preview.querySelector(".hist-tl-preview-link");

    /* Positionen aus den Jahreszahlen berechnen (identisch zur statischen Vorgabe im HTML). */
    bars.forEach(function (bar) {
      var t = TOPICS[bar.getAttribute("data-topic")];
      if (!t) return;
      bar.style.setProperty("--s", pos(t.start).toFixed(4));
      bar.style.setProperty("--e", pos(t.end).toFixed(4));
      var name = bar.closest(".hist-tl-row").querySelector(".hist-tl-label");
      bar.setAttribute("aria-label", (name ? name.textContent : "") + ", " + t.period + ". Thema öffnen");
    });

    var coarse = window.matchMedia && window.matchMedia("(hover: none), (pointer: coarse)");
    var selected = null;

    function show(bar) {
      var t = TOPICS[bar.getAttribute("data-topic")];
      if (!t) return;
      var name = bar.closest(".hist-tl-row").querySelector(".hist-tl-label");
      preview.setAttribute("data-epoch", t.epoch);
      elEpoch.textContent = EPOCHS[t.epoch];
      elTitle.textContent = name ? name.textContent : "";
      elPeriod.textContent = t.period;
      elDesc.textContent = t.desc;
      elLink.href = bar.getAttribute("href");
      elLink.hidden = false;
      elLink.setAttribute("aria-label", (name ? name.textContent : "Thema") + " öffnen");
      bars.forEach(function (b) { b.classList.toggle("is-active", b === bar); });
    }

    bars.forEach(function (bar) {
      bar.addEventListener("mouseenter", function () { show(bar); });
      bar.addEventListener("focus", function () { show(bar); });
      bar.addEventListener("click", function (ev) {
        /* Nur echte Touch-/Stift-Tippgesten zeigen zuerst die Vorschau; Mausklick und Tastatur (Enter) öffnen direkt. */
        var touchLike = ev.pointerType === "touch" || ev.pointerType === "pen" ||
          (!ev.pointerType && ev.detail > 0 && coarse && coarse.matches && window.matchMedia("(pointer: coarse)").matches);
        if (touchLike && selected !== bar) {
          ev.preventDefault();
          selected = bar;
          show(bar);
        }
      });
    });

  }

  function initFilters() {
    var group = document.querySelector("[data-hist-filters]");
    if (!group) return;
    var buttons = Array.prototype.slice.call(group.querySelectorAll(".hist-filter"));
    var sections = Array.prototype.slice.call(document.querySelectorAll(".hist-epoch"));
    var rows = Array.prototype.slice.call(document.querySelectorAll(".hist-tl-row"));
    var keys = Array.prototype.slice.call(document.querySelectorAll(".hist-tl-key"));
    var status = document.querySelector("[data-hist-status]");

    function apply(filter) {
      var visible = 0;
      sections.forEach(function (sec) {
        var on = filter === "alle" || sec.getAttribute("data-epoch") === filter;
        sec.hidden = !on;
        if (on) visible += sec.querySelectorAll(".hist-card").length;
      });
      rows.forEach(function (row) {
        row.classList.toggle("is-dimmed", !(filter === "alle" || row.getAttribute("data-epoch") === filter));
      });
      keys.forEach(function (key) {
        key.classList.toggle("is-dimmed", !(filter === "alle" || key.getAttribute("data-epoch") === filter));
      });
      buttons.forEach(function (btn) {
        btn.setAttribute("aria-pressed", btn.getAttribute("data-filter") === filter ? "true" : "false");
      });
      if (status) {
        var label = buttons.filter(function (b) { return b.getAttribute("data-filter") === filter; })[0];
        var name = label ? label.textContent.replace(/\s*\(\d+\)\s*$/, "").trim() : "";
        status.textContent = filter === "alle"
          ? "Alle " + visible + " Themen werden angezeigt."
          : visible + " Themen im Bereich „" + name + "“ werden angezeigt.";
      }
    }

    buttons.forEach(function (btn) {
      btn.addEventListener("click", function () { apply(btn.getAttribute("data-filter")); });
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
