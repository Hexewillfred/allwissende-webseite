/* Globale Website-Suche in der Kopfzeile.
 * Lädt data/search-index.json (erzeugt von scripts/build-search-index.py)
 * erst beim ersten Fokus/Öffnen. Keine externen Abhängigkeiten. */
(function () {
  "use strict";

  var INDEX_URL = "data/search-index.json?v=search10";
  var MOBILE_QUERY = "(max-width: 780px)";
  var MAX_RESULTS = 10;

  var mount = document.querySelector("[data-site-search]");
  if (!mount || mount.getAttribute("data-ready") === "1") return;
  mount.setAttribute("data-ready", "1");

  var mobileMq = window.matchMedia(MOBILE_QUERY);
  function isMobile() { return mobileMq.matches; }

  var ICON_SEARCH = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 16l4.5 4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  var ICON_CLOSE = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

  mount.innerHTML =
    '<button type="button" class="site-search-toggle" aria-label="Website durchsuchen" aria-haspopup="dialog" aria-expanded="false">' + ICON_SEARCH + "</button>" +
    '<div class="site-search-box" role="search">' +
      '<span class="site-search-icon">' + ICON_SEARCH + "</span>" +
      '<input type="search" class="site-search-input" placeholder="Suchen…" aria-label="Website durchsuchen" ' +
        'autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" ' +
        'role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="site-search-list" />' +
      '<button type="button" class="site-search-clear" aria-label="Eingabe löschen" hidden>&times;</button>' +
      '<kbd class="site-search-kbd" aria-hidden="true">/</kbd>' +
    "</div>" +
    '<div class="site-search-panel" id="site-search-panel">' +
      '<div class="site-search-status" role="status" aria-live="polite"></div>' +
      '<ul class="site-search-list" id="site-search-list" role="listbox" aria-label="Suchergebnisse"></ul>' +
      '<div class="site-search-foot" aria-hidden="true"><span><kbd>↑</kbd><kbd>↓</kbd> wählen</span><span><kbd>Enter</kbd> öffnen</span><span><kbd>Esc</kbd> schließen</span></div>' +
    "</div>";

  var overlay = document.createElement("div");
  overlay.className = "site-search-overlay";
  overlay.hidden = true;
  overlay.innerHTML =
    '<div class="site-search-dialog" role="dialog" aria-modal="true" aria-label="Website durchsuchen">' +
      '<div class="site-search-overlay-bar"></div>' +
      '<div class="site-search-overlay-body"></div>' +
    "</div>";
  document.body.appendChild(overlay);

  var toggle = mount.querySelector(".site-search-toggle");
  var box = mount.querySelector(".site-search-box");
  var input = mount.querySelector(".site-search-input");
  var clearBtn = mount.querySelector(".site-search-clear");
  var panel = mount.querySelector(".site-search-panel");
  var statusEl = mount.querySelector(".site-search-status");
  var list = mount.querySelector(".site-search-list");
  var foot = mount.querySelector(".site-search-foot");
  var overlayBar = overlay.querySelector(".site-search-overlay-bar");
  var overlayBody = overlay.querySelector(".site-search-overlay-body");

  var closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "site-search-close";
  closeBtn.setAttribute("aria-label", "Suche schließen");
  closeBtn.innerHTML = ICON_CLOSE;

  var indexPromise = null;
  var pages = null;
  var results = [];
  var active = -1;
  var overlayOpen = false;
  var lastQuery = "";

  /* ---------- Normalisierung (Umlaute, Diakritika, Groß/Klein) ---------- */
  function normalizeWithMap(str) {
    var out = "";
    var map = [];
    for (var i = 0; i < str.length; i++) {
      var ch = str[i];
      var low = ch.toLowerCase();
      var rep;
      if (low === "ä") rep = "ae";
      else if (low === "ö") rep = "oe";
      else if (low === "ü") rep = "ue";
      else if (low === "ß") rep = "ss";
      else if (low === "æ") rep = "ae";
      else if (low === "œ") rep = "oe";
      else {
        rep = low.normalize ? low.normalize("NFD").replace(/[\u0300-\u036f]/g, "") : low;
        if (!rep) rep = low;
      }
      for (var j = 0; j < rep.length; j++) {
        out += rep[j];
        map.push(i);
      }
    }
    map.push(str.length);
    return { norm: out, map: map };
  }
  function norm(str) { return normalizeWithMap(str || "").norm; }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* Findet alle Vorkommen der Terme im Originaltext (normalisiert verglichen). */
  function findMatches(text, terms) {
    var nm = normalizeWithMap(text);
    var ranges = [];
    terms.forEach(function (t) {
      if (!t) return;
      var from = 0, idx;
      while ((idx = nm.norm.indexOf(t, from)) !== -1) {
        var start = nm.map[idx];
        var endIdx = idx + t.length;
        var end = endIdx >= nm.map.length ? text.length : nm.map[endIdx];
        // Falls das Ende mitten in einer expandierten Ersetzung liegt, Zeichen ganz einschließen
        if (end <= start) end = start + 1;
        ranges.push([start, end]);
        from = idx + Math.max(1, t.length);
      }
    });
    if (!ranges.length) return [];
    ranges.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    var merged = [ranges[0]];
    for (var i = 1; i < ranges.length; i++) {
      var last = merged[merged.length - 1];
      if (ranges[i][0] <= last[1]) last[1] = Math.max(last[1], ranges[i][1]);
      else merged.push(ranges[i]);
    }
    return merged;
  }

  function highlight(text, terms) {
    var ranges = findMatches(text, terms);
    if (!ranges.length) return escapeHtml(text);
    var html = "", pos = 0;
    ranges.forEach(function (r) {
      html += escapeHtml(text.slice(pos, r[0])) + "<mark>" + escapeHtml(text.slice(r[0], r[1])) + "</mark>";
      pos = r[1];
    });
    return html + escapeHtml(text.slice(pos));
  }

  function containsAll(hay, terms) {
    for (var i = 0; i < terms.length; i++) if (hay.indexOf(terms[i]) === -1) return false;
    return true;
  }
  function countOcc(hay, t) {
    var n = 0, from = 0, idx;
    while ((idx = hay.indexOf(t, from)) !== -1) { n++; from = idx + t.length; if (n > 20) break; }
    return n;
  }
  function wordStart(hay, t) {
    var idx = hay.indexOf(t);
    while (idx !== -1) {
      if (idx === 0 || !/[a-z0-9]/.test(hay[idx - 1])) return true;
      idx = hay.indexOf(t, idx + 1);
    }
    return false;
  }

  /* ---------- Index ---------- */
  function headingText(h) { return Array.isArray(h) ? h[0] : (h && h.text) || ""; }
  function headingId(h) { return Array.isArray(h) ? h[1] || "" : (h && h.id) || ""; }

  function prepare(data) {
    var arr = (data && data.pages) || [];
    return arr.map(function (p) {
      var heads = (p.headings || []).map(function (h) {
        return { text: headingText(h), id: headingId(h), n: norm(headingText(h)) };
      });
      var e = {
        url: p.url,
        title: p.title || p.url,
        section: p.section || "",
        topic: p.topic || "",
        chapter: p.chapter || "",
        alt: p.alt || "",
        text: p.text || "",
        headings: heads
      };
      e.nTitle = norm(e.title);
      e.nAlt = norm(e.alt);
      e.nTopic = norm(e.topic + " " + e.chapter);
      e.nHeads = heads.map(function (h) { return h.n; }).join(" \n ");
      e.nText = norm(e.text);
      e.nAll = [e.nTitle, e.nAlt, e.nTopic, e.nHeads, e.nText, norm(e.section)].join(" \n ");
      return e;
    });
  }

  function loadIndex() {
    if (indexPromise) return indexPromise;
    setStatus("Suchindex wird geladen …", true);
    indexPromise = fetch(INDEX_URL, { credentials: "same-origin" })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(function (data) {
        pages = prepare(data);
        return pages;
      })
      .catch(function (err) {
        indexPromise = null;
        setStatus("Die Suche konnte nicht geladen werden.", true);
        throw err;
      });
    return indexPromise;
  }

  /* ---------- Ranking ---------- */
  function scoreHeading(h, q, terms) {
    if (h.n === q) return 520;
    if (!containsAll(h.n, terms)) return 0;
    var s = 300;
    if (h.n.indexOf(q) === 0) s += 60;
    else if (wordStart(h.n, terms[0])) s += 30;
    if (h.n.indexOf(q) !== -1) s += 40;
    s += Math.max(0, 30 - h.n.length / 4);
    return s;
  }

  function search(query) {
    var q = norm(query).trim().replace(/\s+/g, " ");
    if (!q || !pages) return [];
    var terms = q.split(" ").filter(Boolean);
    var out = [];
    pages.forEach(function (p) {
      if (!containsAll(p.nAll, terms)) return;
      var score = 0;
      var titleHasAll = containsAll(p.nTitle, terms) || containsAll(p.nAlt, terms);
      if (p.nTitle === q || p.nAlt === q) score = 1000;
      else if (titleHasAll) {
        score = 600;
        if (p.nTitle.indexOf(q) === 0) score += 80;
        else if (wordStart(p.nTitle, terms[0])) score += 40;
        if (p.nTitle.indexOf(q) !== -1) score += 30;
      }
      var bestHead = null, bestHeadScore = 0;
      p.headings.forEach(function (h) {
        var hs = scoreHeading(h, q, terms);
        if (hs > bestHeadScore) { bestHeadScore = hs; bestHead = h; }
      });
      if (bestHeadScore) score = Math.max(score, bestHeadScore);
      var topicHasAll = containsAll(p.nTopic, terms);
      if (topicHasAll) score = Math.max(score, 200 + (p.nTopic.indexOf(q) !== -1 ? 20 : 0));
      if (norm(p.topic) === q && !p.chapter) score = Math.max(score, 560);
      var textHits = 0;
      terms.forEach(function (t) { textHits += countOcc(p.nText, t); });
      if (!score) score = 100;
      score += Math.min(textHits, 15) * 1.5;
      if (titleHasAll) score += 10;

      // Sprungziel: beste passende Überschrift mit Anker, außer der Titel passt exakt
      var href = p.url;
      var anchorHeading = null;
      if (bestHead && bestHead.id && p.nTitle !== q && p.nAlt !== q) {
        href = p.url + "#" + bestHead.id;
        anchorHeading = bestHead;
      }
      out.push({ page: p, score: score, href: href, heading: anchorHeading, bestHead: bestHead, titleHasAll: titleHasAll });
    });
    out.sort(function (a, b) {
      return b.score - a.score || a.page.title.localeCompare(b.page.title, "de");
    });
    return out;
  }

  /* ---------- Snippet ---------- */
  function snippetFor(r, terms) {
    var p = r.page;
    var candidates = [];
    if (r.bestHead) candidates.push(r.bestHead.text);
    var parts = p.text.split(" · ");
    for (var i = 0; i < parts.length; i++) candidates.push(parts[i]);
    var best = null, bestScore = 0;
    candidates.forEach(function (c, idx) {
      var n = norm(c);
      var hit = 0;
      terms.forEach(function (t) { if (n.indexOf(t) !== -1) hit++; });
      if (!hit) return;
      var s = hit * 100 - idx * 0.01;
      if (s > bestScore) { bestScore = s; best = c; }
    });
    if (!best) best = parts[0] || p.text;
    best = best.trim();
    var maxLen = isMobile() ? 120 : 170;
    if (best.length <= maxLen) return best;
    var ranges = findMatches(best, terms);
    var center = ranges.length ? ranges[0][0] : 0;
    var start = Math.max(0, center - Math.floor(maxLen / 3));
    var end = Math.min(best.length, start + maxLen);
    if (start > 0) {
      var sp = best.indexOf(" ", start);
      if (sp !== -1 && sp < center) start = sp + 1;
    }
    if (end < best.length) {
      var ep = best.lastIndexOf(" ", end);
      if (ep > start + 20) end = ep;
    }
    return (start > 0 ? "… " : "") + best.slice(start, end).trim() + (end < best.length ? " …" : "");
  }

  /* ---------- Rendering ---------- */
  function setStatus(msg, show) {
    statusEl.textContent = msg || "";
    statusEl.hidden = !show;
  }

  function metaLine(p) {
    var bits = [];
    if (p.topic) bits.push(p.topic);
    if (p.chapter) bits.push(p.chapter);
    return bits.join(" · ");
  }

  function render(query) {
    lastQuery = query;
    var q = query.trim();
    clearBtn.hidden = !input.value;
    active = -1;
    input.removeAttribute("aria-activedescendant");
    if (!q) {
      results = [];
      list.innerHTML = "";
      foot.hidden = true;
      if (pages) setStatus("Tippe einen Suchbegriff, z. B. Napoleon, Kilimandscharo oder Köppen.", true);
      closePanelIfEmpty();
      return;
    }
    if (!pages) {
      loadIndex().then(function () { if (input.value.trim() === q) render(input.value); }).catch(function () {});
      openPanel();
      return;
    }
    results = search(q);
    var terms = norm(q).trim().split(/\s+/).filter(Boolean);
    var shown = results.slice(0, MAX_RESULTS);
    if (!results.length) {
      list.innerHTML = "";
      foot.hidden = true;
      setStatus("Keine Treffer für „" + q + "“.", true);
      openPanel();
      return;
    }
    setStatus(results.length === 1 ? "1 Treffer" : results.length + " Treffer" + (results.length > shown.length ? " · Top " + shown.length + " angezeigt" : ""), true);
    list.innerHTML = shown.map(function (r, i) {
      var p = r.page;
      var meta = metaLine(p);
      var snip = snippetFor(r, terms);
      var sec = p.section || "";
      var secClass = "site-search-badge site-search-badge--" + norm(sec).replace(/[^a-z]/g, "");
      return '<li class="site-search-item" role="option" id="site-search-opt-' + i + '" aria-selected="false">' +
        '<a class="site-search-link" href="' + escapeHtml(r.href) + '" tabindex="-1">' +
          '<span class="site-search-row">' +
            '<span class="' + secClass + '">' + escapeHtml(sec) + "</span>" +
            (meta ? '<span class="site-search-meta">' + highlight(meta, terms) + "</span>" : "") +
          "</span>" +
          '<span class="site-search-title">' + highlight(p.title, terms) + "</span>" +
          (r.heading ? '<span class="site-search-anchor">↳ ' + highlight(r.heading.text, terms) + "</span>" : "") +
          (snip && !(r.heading && norm(snip) === norm(r.heading.text)) ? '<span class="site-search-snippet">' + highlight(snip, terms) + "</span>" : "") +
        "</a></li>";
    }).join("");
    foot.hidden = isMobile();
    openPanel();
  }

  function items() { return list.querySelectorAll(".site-search-item"); }

  function setActive(i) {
    var its = items();
    if (!its.length) { active = -1; return; }
    if (i < 0) i = its.length - 1;
    if (i >= its.length) i = 0;
    active = i;
    for (var k = 0; k < its.length; k++) {
      var on = k === i;
      its[k].classList.toggle("is-active", on);
      its[k].setAttribute("aria-selected", on ? "true" : "false");
    }
    input.setAttribute("aria-activedescendant", its[i].id);
    var el = its[i];
    var top = el.offsetTop, bottom = top + el.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
    if (isMobile()) {
      var bt = el.getBoundingClientRect(), bb = overlayBody.getBoundingClientRect();
      if (bt.top < bb.top || bt.bottom > bb.bottom) el.scrollIntoView({ block: "nearest" });
    }
  }

  function panelVisible() {
    return overlayOpen || mount.classList.contains("is-open");
  }

  function openPanel() {
    if (isMobile()) {
      if (!overlayOpen) openOverlay(false);
      return;
    }
    mount.classList.add("is-open");
    input.setAttribute("aria-expanded", "true");
  }

  function closePanelIfEmpty() {
    if (!isMobile()) closeDropdown();
  }

  function closeDropdown() {
    mount.classList.remove("is-open");
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  }

  function openOverlay(focus) {
    if (overlayOpen) return;
    overlayOpen = true;
    overlayBar.appendChild(box);
    overlayBar.appendChild(closeBtn);
    overlayBody.appendChild(panel);
    overlay.hidden = false;
    document.documentElement.classList.add("site-search-locked");
    toggle.setAttribute("aria-expanded", "true");
    if (focus !== false) {
      setTimeout(function () { input.focus(); }, 30);
    }
    loadIndex().then(function () { if (overlayOpen) render(input.value); }).catch(function () {});
  }

  function closeOverlay(restoreFocus) {
    if (!overlayOpen) return;
    overlayOpen = false;
    mount.appendChild(box);
    mount.appendChild(panel);
    overlay.hidden = true;
    document.documentElement.classList.remove("site-search-locked");
    toggle.setAttribute("aria-expanded", "false");
    input.setAttribute("aria-expanded", "false");
    if (restoreFocus !== false) toggle.focus();
  }

  function syncMode() {
    if (!isMobile() && overlayOpen) {
      // Beim Wechsel auf Desktop: Overlay schließen, Elemente zurück in die Kopfzeile
      overlayOpen = false;
      mount.appendChild(box);
      mount.appendChild(panel);
      overlay.hidden = true;
      document.documentElement.classList.remove("site-search-locked");
      toggle.setAttribute("aria-expanded", "false");
    }
  }
  if (mobileMq.addEventListener) mobileMq.addEventListener("change", syncMode);
  else if (mobileMq.addListener) mobileMq.addListener(syncMode);

  /* ---------- Events ---------- */
  toggle.addEventListener("click", function () {
    if (overlayOpen) closeOverlay();
    else openOverlay(true);
  });
  closeBtn.addEventListener("click", function () { closeOverlay(true); });
  overlay.addEventListener("click", function (e) {
    if (e.target === overlay) closeOverlay(true);
  });

  input.addEventListener("focus", function () {
    loadIndex().then(function () {
      if (document.activeElement === input && input.value.trim()) render(input.value);
    }).catch(function () {});
  });
  input.addEventListener("input", function () { render(input.value); });
  input.addEventListener("click", function () {
    if (!isMobile() && !mount.classList.contains("is-open") && input.value.trim()) render(input.value);
  });

  clearBtn.addEventListener("mousedown", function (e) { e.preventDefault(); });
  clearBtn.addEventListener("click", function () {
    input.value = "";
    render("");
    input.focus();
  });

  input.addEventListener("keydown", function (e) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!panelVisible() && input.value.trim()) render(input.value);
      setActive(active + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive(active <= 0 ? items().length - 1 : active - 1);
    } else if (e.key === "Enter") {
      var its = items();
      if (!its.length) return;
      e.preventDefault();
      var idx = active >= 0 ? active : 0;
      var a = its[idx].querySelector("a");
      if (a) window.location.href = a.getAttribute("href");
    } else if (e.key === "Escape") {
      if (overlayOpen) { e.preventDefault(); closeOverlay(true); }
      else if (mount.classList.contains("is-open")) { e.preventDefault(); closeDropdown(); }
      else if (input.value) { input.value = ""; clearBtn.hidden = true; }
    } else if (e.key === "Tab" && overlayOpen) {
      // Fokus im Dialog halten
      var focusables = [input, clearBtn.hidden ? null : clearBtn, closeBtn].filter(Boolean);
      var first = focusables[0], last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  overlay.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && overlayOpen) { e.preventDefault(); closeOverlay(true); }
  });

  list.addEventListener("mousemove", function (e) {
    var li = e.target.closest(".site-search-item");
    if (!li) return;
    var its = items();
    for (var i = 0; i < its.length; i++) if (its[i] === li && active !== i) { setActive(i); break; }
  });

  document.addEventListener("click", function (e) {
    if (overlayOpen) return;
    if (!mount.contains(e.target)) closeDropdown();
  });

  document.addEventListener("keydown", function (e) {
    if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
    var t = e.target;
    var tag = t && t.tagName ? t.tagName.toLowerCase() : "";
    if (tag === "input" || tag === "textarea" || tag === "select" || (t && t.isContentEditable)) return;
    e.preventDefault();
    if (isMobile()) openOverlay(true);
    else { input.focus(); if (input.value.trim()) render(input.value); }
  });

  // Bei Zurück-Navigation (bfcache) Dropdown schließen
  window.addEventListener("pageshow", function () { closeDropdown(); if (overlayOpen) closeOverlay(false); });
})();
