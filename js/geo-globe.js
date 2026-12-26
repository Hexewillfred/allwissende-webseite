/* Interaktiver 3D-Weltglobus für geografie.html
   D3-Geo Orthographic auf Canvas (devicePixelRatio-skaliert), Daten lokal aus data/. */
(function () {
  "use strict";

  var root = document.getElementById("geo-globe");
  if (!root || typeof d3 === "undefined" || typeof topojson === "undefined") return;

  var canvas = document.getElementById("geo-globe-canvas");
  var ctx = canvas.getContext("2d");
  var stage = canvas.parentElement;
  var tip = document.getElementById("geo-globe-tip");
  var statusEl = document.getElementById("geo-globe-status");
  var searchInput = document.getElementById("geo-globe-search");
  var suggestList = document.getElementById("geo-globe-suggest");
  var rotateBtn = document.getElementById("geo-globe-rotate");
  var info = document.getElementById("geo-globe-info");
  var continentBtns = Array.prototype.slice.call(root.querySelectorAll("[data-continent]"));

  var CONTINENTS = {
    europa: { name: "Europa", center: [15, 54], zoom: 1.55 },
    afrika: { name: "Afrika", center: [20, 3], zoom: 1.15 },
    asien: { name: "Asien", center: [90, 42], zoom: 1.0 },
    nordamerika: { name: "Nordamerika", center: [-100, 45], zoom: 1.05 },
    suedamerika: { name: "Südamerika", center: [-60, -18], zoom: 1.2 },
    "australien-ozeanien": { name: "Australien & Ozeanien", center: [150, -24], zoom: 1.2 },
    antarktika: { name: "Antarktika", center: [10, -78], zoom: 1.1 }
  };
  var NO_ID = { "Kosovo": "KOS", "Somaliland": "SOL", "N. Cyprus": "CYN" };

  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var state = {
    features: [],
    byKey: {},
    meta: {},
    list: [],
    rotation: [-10, -30, 0],
    zoom: 1,
    hover: null,
    selected: null,
    autoRotate: !reduceMotion,
    anim: null,
    width: 0,
    height: 0,
    baseScale: 100,
    ready: false
  };

  var projection = d3.geoOrthographic().clipAngle(90).precision(0.3);
  var path = d3.geoPath(projection, ctx);
  var graticule = d3.geoGraticule().step([15, 15])();
  var sphere = { type: "Sphere" };

  function keyOf(f) {
    if (f.id !== undefined && f.id !== null) return String(f.id);
    return NO_ID[f.properties && f.properties.name] || (f.properties && f.properties.name);
  }

  function metaOf(f) { return f ? state.meta[keyOf(f)] : null; }

  /* Fokuspunkt: Schwerpunkt des größten Polygons (Kernland), damit Multi-Polygon-Länder
     wie Frankreich (Überseegebiete) oder die USA (Alaska/Hawaii) nicht daneben landen. */
  function polygonArea(coords) {
    var a = d3.geoArea({ type: "Polygon", coordinates: coords });
    return a > 2 * Math.PI ? 4 * Math.PI - a : a; // Winding-Order: ggf. Komplement der Kugel
  }
  var focusCache = {};
  function focusPoint(f) {
    var key = keyOf(f);
    if (focusCache[key]) return focusCache[key];
    var g = f.geometry, pt;
    if (g && g.type === "MultiPolygon" && g.coordinates.length > 1) {
      var best = null, bestArea = -1;
      g.coordinates.forEach(function (poly) {
        var a = polygonArea(poly);
        if (a > bestArea) { bestArea = a; best = poly; }
      });
      pt = d3.geoCentroid({ type: "Polygon", coordinates: best });
    } else {
      pt = d3.geoCentroid(f);
    }
    focusCache[key] = pt;
    return pt;
  }

  var nfInt = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 });

  function formatPop(m) {
    if (m.einwohner === null || m.einwohner === undefined) return m.einwohnerText || "Keine Angabe";
    var n = m.einwohner;
    var exact = nfInt.format(n);
    if (n >= 1e9) return (n / 1e9).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " Mrd. (" + exact + ")";
    if (n >= 1e6) return (n / 1e6).toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " Mio. (" + exact + ")";
    return exact;
  }
  function formatArea(n) { return nfInt.format(Math.round(n)) + " km²"; }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function norm(s) {
    return String(s).toLowerCase()
      .replace(/ä/g, "a").replace(/ö/g, "o").replace(/ü/g, "u").replace(/ß/g, "ss")
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, " ").trim();
  }

  /* ---------- Größe & Zeichnen ---------- */
  function resize() {
    var rect = stage.getBoundingClientRect();
    var w = Math.max(240, Math.round(rect.width));
    var h = w; // quadratische Bühne
    var dpr = Math.min(window.devicePixelRatio || 1, 3);
    state.width = w; state.height = h;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    state.baseScale = (Math.min(w, h) / 2) * 0.86;
    draw();
  }

  function currentScale() { return state.baseScale * state.zoom; }

  function draw() {
    var w = state.width, h = state.height;
    if (!w) return;
    projection.rotate(state.rotation).translate([w / 2, h / 2]).scale(currentScale());
    ctx.clearRect(0, 0, w, h);
    var cx = w / 2, cy = h / 2, R = currentScale();

    // Atmosphären-Glow
    var glow = ctx.createRadialGradient(cx, cy, R * 0.92, cx, cy, R * 1.16);
    glow.addColorStop(0, "rgba(92, 184, 234, 0.0)");
    glow.addColorStop(0.12, "rgba(110, 200, 245, 0.30)");
    glow.addColorStop(0.45, "rgba(92, 184, 234, 0.12)");
    glow.addColorStop(1, "rgba(92, 184, 234, 0)");
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.16, 0, Math.PI * 2);
    ctx.fillStyle = glow;
    ctx.fill();

    // Ozean mit Tiefe
    var ocean = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R * 1.05);
    ocean.addColorStop(0, "#123a5c");
    ocean.addColorStop(0.55, "#0a2540");
    ocean.addColorStop(1, "#04101f");
    ctx.beginPath();
    path(sphere);
    ctx.fillStyle = ocean;
    ctx.fill();

    // Gradnetz
    ctx.beginPath();
    path(graticule);
    ctx.strokeStyle = "rgba(140, 200, 235, 0.16)";
    ctx.lineWidth = 0.6;
    ctx.stroke();

    if (!state.ready) return;

    // Landmassen
    var selKey = state.selected ? keyOf(state.selected) : null;
    var hovKey = state.hover ? keyOf(state.hover) : null;
    for (var i = 0; i < state.features.length; i++) {
      var f = state.features[i];
      var k = keyOf(f);
      ctx.beginPath();
      path(f);
      if (k === selKey) {
        ctx.fillStyle = "#e6bf6a";
      } else if (k === hovKey) {
        ctx.fillStyle = "#5fc3ee";
      } else {
        ctx.fillStyle = "#2f6b7f";
      }
      ctx.fill();
    }
    // Grenzen
    ctx.lineJoin = "round";
    for (var j = 0; j < state.features.length; j++) {
      ctx.beginPath();
      path(state.features[j]);
      ctx.strokeStyle = "rgba(190, 228, 245, 0.55)";
      ctx.lineWidth = 0.55;
      ctx.stroke();
    }
    if (state.hover && keyOf(state.hover) !== selKey) {
      ctx.beginPath();
      path(state.hover);
      ctx.strokeStyle = "rgba(225, 246, 255, 0.95)";
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    if (state.selected) {
      ctx.save();
      ctx.beginPath();
      path(state.selected);
      ctx.shadowColor = "rgba(240, 200, 110, 0.9)";
      ctx.shadowBlur = 14;
      ctx.strokeStyle = "#ffe3a1";
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    }

    // Kugelrand + innerer Schatten für Kugeleindruck
    var shade = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.35, R * 0.55, cx, cy, R);
    shade.addColorStop(0, "rgba(0, 0, 0, 0)");
    shade.addColorStop(0.8, "rgba(0, 0, 0, 0.08)");
    shade.addColorStop(1, "rgba(0, 0, 0, 0.42)");
    ctx.beginPath();
    path(sphere);
    ctx.fillStyle = shade;
    ctx.fill();
    ctx.beginPath();
    path(sphere);
    ctx.strokeStyle = "rgba(150, 215, 250, 0.55)";
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }

  var framePending = false;
  function scheduleDraw() {
    if (framePending) return;
    framePending = true;
    requestAnimationFrame(function () { framePending = false; draw(); });
  }

  /* ---------- Treffer ---------- */
  function featureAt(px, py) {
    if (!state.ready) return null;
    var coords = projection.invert([px, py]);
    if (!coords || !isFinite(coords[0]) || !isFinite(coords[1])) return null;
    var center = projection.invert([state.width / 2, state.height / 2]);
    if (d3.geoDistance(coords, center) > Math.PI / 2) return null;
    for (var i = 0; i < state.features.length; i++) {
      if (d3.geoContains(state.features[i], coords)) return state.features[i];
    }
    return null;
  }

  function canvasPoint(ev) {
    var r = canvas.getBoundingClientRect();
    return [ev.clientX - r.left, ev.clientY - r.top];
  }

  /* ---------- Animationen ---------- */
  function stopAnim() {
    if (state.anim) { state.anim.stop(); state.anim = null; }
  }

  function normalizeLon(d) {
    while (d > 180) d -= 360;
    while (d < -180) d += 360;
    return d;
  }

  function flyTo(lon, lat, zoom, done) {
    stopAnim();
    state.hover = null;
    hideTip();
    var from = state.rotation.slice();
    var to = [-lon, -lat, 0];
    var dLon = normalizeLon(to[0] - from[0]);
    var dLat = to[1] - from[1];
    var z0 = state.zoom, z1 = zoom || state.zoom;
    if (reduceMotion) {
      state.rotation = [from[0] + dLon, to[1], 0];
      state.zoom = z1; draw(); if (done) done(); return;
    }
    var duration = 750;
    state.anim = d3.timer(function (elapsed) {
      var t = Math.min(1, elapsed / duration);
      var e = d3.easeCubicOut(t);
      if (t >= 1) {
        // exakt auf dem Ziel stehen bleiben
        state.rotation = [from[0] + dLon, to[1], 0];
        state.zoom = z1;
        stopAnim();
        draw();
        if (done) done();
        return;
      }
      state.rotation = [from[0] + dLon * e, from[1] + dLat * e, 0];
      state.zoom = z0 + (z1 - z0) * e;
      draw();
    });
  }

  function setAutoRotate(on) {
    state.autoRotate = !!on;
    rotateBtn.setAttribute("aria-pressed", state.autoRotate ? "false" : "true");
    rotateBtn.innerHTML = state.autoRotate
      ? '<span aria-hidden="true">❚❚</span> Rotation pausieren'
      : '<span aria-hidden="true">▶</span> Rotation starten';
  }

  var lastTick = null;
  d3.timer(function (elapsed) {
    if (lastTick === null) { lastTick = elapsed; return; }
    var dt = elapsed - lastTick;
    lastTick = elapsed;
    if (!state.autoRotate || !state.ready || gesture || state.anim) return;
    state.rotation = [state.rotation[0] + dt * 0.004, state.rotation[1], 0];
    draw();
  });

  /* ---------- Auswahl & Info-Karte ---------- */
  function renderInitial() {
    info.innerHTML =
      '<div class="geo-globe-info-empty">' +
      '<span class="geo-tag">Länder-Info</span>' +
      '<h3>Ein Land entdecken</h3>' +
      '<p>Klicke ein Land auf dem Globus an oder nutze die Suche. Du kannst die Kugel mit Maus oder Finger drehen und zoomen.</p>' +
      '<dl class="geo-globe-facts">' +
      '<div><dt>Dargestellte Länder &amp; Gebiete</dt><dd>' + (state.list.length || 177) + '</dd></div>' +
      '<div><dt>Kontinente</dt><dd>7</dd></div>' +
      '<div><dt>Weltbevölkerung</dt><dd>ca. 8,1 Mrd.</dd></div>' +
      '<div><dt>Erdoberfläche</dt><dd>ca. 510 Mio. km²</dd></div>' +
      '</dl>' +
      '<p class="geo-globe-quick-label">Schnellauswahl</p>' +
      '<div class="geo-globe-quick"></div>' +
      '</div>';
    var quick = info.querySelector(".geo-globe-quick");
    ["Deutschland", "Ägypten", "Japan", "Kanada", "Brasilien", "Australien", "Antarktika"].forEach(function (n) {
      var item = state.list.filter(function (x) { return x.meta.name === n; })[0];
      if (!item) return;
      var b = document.createElement("button");
      b.type = "button";
      b.className = "geo-globe-chip";
      b.textContent = n;
      b.addEventListener("click", function () { selectFeature(item.feature, true); });
      quick.appendChild(b);
    });
  }

  function renderInfo(f) {
    var m = metaOf(f);
    if (!m) {
      info.innerHTML = '<div class="geo-globe-info-empty"><h3>' + escapeHtml(f.properties.name) + '</h3><p>Für dieses Gebiet liegen keine Daten vor.</p></div>';
      return;
    }
    var contName = m.kontinent;
    function fact(label, field, value) {
      return '<div class="geo-globe-fact"><dt><span class="geo-globe-fact-label">' + escapeHtml(label) + '</span>:</dt> <dd data-field="' + field + '">' + escapeHtml(value) + '</dd></div>';
    }
    info.innerHTML =
      '<div class="geo-globe-info-card">' +
      '<span class="geo-tag">' + escapeHtml(contName) + '</span>' +
      '<h3 class="geo-globe-country">' + escapeHtml(m.name) + '</h3>' +
      '<dl class="geo-globe-facts geo-globe-facts--compact">' +
      fact("Hauptstadt", "hauptstadt", m.hauptstadt) +
      fact("Sprache", "sprache", m.sprache) +
      fact("Währung", "waehrung", m.waehrung) +
      fact("Einwohnerzahl", "einwohner", formatPop(m)) +
      fact("Fläche", "flaeche", formatArea(m.flaeche)) +
      '</dl>' +
      '</div>';
  }

  function selectFeature(f, fly, zoom) {
    state.selected = f;
    setAutoRotate(false);
    renderInfo(f);
    var m = metaOf(f);
    if (statusEl) statusEl.textContent = m ? m.name + " ausgewählt, " + m.kontinent : "";
    if (fly) {
      var c = focusPoint(f);
      var targetZoom = zoom;
      if (!targetZoom) {
        targetZoom = state.zoom < 1.25 ? 1.25 : state.zoom;
        if (m && m.kontinent === "Antarktika") targetZoom = 1.1;
      }
      flyTo(c[0], c[1], targetZoom);
    } else {
      draw();
    }
  }

  /* ---------- Zeiger-Interaktion ---------- */
  var DRAG_THRESHOLD_MOUSE = 6;  // px
  var DRAG_THRESHOLD_TOUCH = 10; // px – Finger-Taps zittern oft um 4–8 px
  var pointers = new Map();
  var gesture = null; // { id, type, start, last, moved, multi }
  var pinchDist = 0;
  var lastTapHandled = 0;

  function thresholdFor(type) { return type === "mouse" ? DRAG_THRESHOLD_MOUSE : DRAG_THRESHOLD_TOUCH; }

  canvas.addEventListener("pointerdown", function (ev) {
    if (ev.pointerType === "mouse" && ev.button !== 0) return;
    try { if (canvas.setPointerCapture) canvas.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
    pointers.set(ev.pointerId, [ev.clientX, ev.clientY]);
    if (pointers.size === 1) {
      gesture = { id: ev.pointerId, type: ev.pointerType, start: [ev.clientX, ev.clientY], last: [ev.clientX, ev.clientY], moved: false, multi: false };
      stopAnim(); // laufende Flug-Animation: Nutzer übernimmt
    } else if (pointers.size === 2) {
      var pts = Array.from(pointers.values());
      pinchDist = Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]);
      if (gesture) { gesture.multi = true; gesture.moved = true; }
      stopAnim();
    }
    canvas.classList.add("is-dragging");
  });

  canvas.addEventListener("pointermove", function (ev) {
    if (pointers.has(ev.pointerId)) pointers.set(ev.pointerId, [ev.clientX, ev.clientY]);

    if (pointers.size === 2) {
      var pts = Array.from(pointers.values());
      var d = Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]);
      if (pinchDist > 0) setZoom(state.zoom * (d / pinchDist));
      pinchDist = d;
      return;
    }

    if (gesture && gesture.id === ev.pointerId && pointers.size === 1) {
      if (!gesture.moved && Math.hypot(ev.clientX - gesture.start[0], ev.clientY - gesture.start[1]) >= thresholdFor(gesture.type)) {
        gesture.moved = true;
        setAutoRotate(false);
        // Drehen beginnt ohne Sprung an der aktuellen Position
        gesture.last = [ev.clientX, ev.clientY];
        return;
      }
      if (gesture.moved) {
        var dx = ev.clientX - gesture.last[0], dy = ev.clientY - gesture.last[1];
        state.hover = null;
        var k = 90 / currentScale();
        var r = state.rotation;
        var phi = Math.max(-90, Math.min(90, r[1] - dy * k));
        state.rotation = [r[0] + dx * k, phi, 0];
        hideTip();
        scheduleDraw();
      }
      gesture.last = [ev.clientX, ev.clientY];
      return;
    }

    if (ev.pointerType === "mouse" && !gesture) {
      var p = canvasPoint(ev);
      var f = featureAt(p[0], p[1]);
      if (f !== state.hover) {
        state.hover = f;
        canvas.style.cursor = f ? "pointer" : "grab";
        scheduleDraw();
      }
      if (f) showTip(metaOf(f), p); else hideTip();
    }
  });

  function handleTap(ev) {
    lastTapHandled = Date.now();
    var rect = canvas.getBoundingClientRect();
    var p = canvasPoint(ev);
    // Maßgeblich ist die Stelle, an der Finger/Maus aufgesetzt wurde (kleiner Versatz beim Loslassen)
    var f = gesture ? featureAt(gesture.start[0] - rect.left, gesture.start[1] - rect.top) : null;
    if (!f) f = featureAt(p[0], p[1]);
    if (f) selectFeature(f, true);
    else setAutoRotate(false);
  }

  function endPointer(ev) {
    var wasActive = gesture && gesture.id === ev.pointerId;
    pointers.delete(ev.pointerId);
    if (pointers.size < 2) pinchDist = 0;
    if (!wasActive) return;
    var g = gesture;
    if (pointers.size === 0) {
      canvas.classList.remove("is-dragging");
      if (!g.moved && !g.multi) handleTap(ev);
      gesture = null;
    } else {
      var rest = Array.from(pointers.keys())[0];
      var pt = pointers.get(rest);
      gesture = { id: rest, type: g.type, start: pt.slice(), last: pt.slice(), moved: true, multi: true };
    }
  }
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", function (ev) {
    // Browser bricht die Geste ab (z. B. Systemgeste): nur aufräumen, keine Auswahl
    pointers.delete(ev.pointerId);
    if (gesture && gesture.id === ev.pointerId) gesture = null;
    if (pointers.size < 2) pinchDist = 0;
    if (pointers.size === 0) canvas.classList.remove("is-dragging");
  });
  canvas.addEventListener("click", function (ev) {
    // Fallback nur, falls pointerup die Auswahl nicht verarbeitet hat (z. B. nach pointercancel)
    if (gesture || Date.now() - lastTapHandled < 700) return;
    if (ev.detail === 0) return;
    var p = canvasPoint(ev);
    var f = featureAt(p[0], p[1]);
    if (f) { lastTapHandled = Date.now(); selectFeature(f, true); }
  });
  canvas.addEventListener("pointerleave", function () {
    if (state.hover) { state.hover = null; scheduleDraw(); }
    hideTip();
  });

  function setZoom(z) {
    state.zoom = Math.max(0.7, Math.min(6, z));
    scheduleDraw();
  }

  canvas.addEventListener("wheel", function (ev) {
    ev.preventDefault();
    stopAnim();
    var factor = Math.exp(-ev.deltaY * 0.0015);
    setZoom(state.zoom * factor);
  }, { passive: false });

  function showTip(m, p) {
    if (!m || !tip) return;
    tip.textContent = m.name;
    tip.hidden = false;
    var x = Math.min(Math.max(p[0] + 14, 4), state.width - tip.offsetWidth - 4);
    var y = Math.max(p[1] - 34, 4);
    tip.style.transform = "translate(" + x + "px," + y + "px)";
  }
  function hideTip() { if (tip) tip.hidden = true; }

  /* ---------- Buttons ---------- */
  document.getElementById("geo-globe-zoom-in").addEventListener("click", function () { stopAnim(); setZoom(state.zoom * 1.3); });
  document.getElementById("geo-globe-zoom-out").addEventListener("click", function () { stopAnim(); setZoom(state.zoom / 1.3); });
  document.getElementById("geo-globe-reset").addEventListener("click", function () {
    state.selected = null;
    continentBtns.forEach(function (b) { b.classList.remove("is-active"); });
    renderInitial();
    flyTo(10, 30, 1);
  });
  rotateBtn.addEventListener("click", function () { stopAnim(); setAutoRotate(!state.autoRotate); });

  continentBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      var c = CONTINENTS[btn.getAttribute("data-continent")];
      if (!c) return;
      setAutoRotate(false);
      continentBtns.forEach(function (b) { b.classList.toggle("is-active", b === btn); });
      flyTo(c.center[0], c.center[1], c.zoom);
      if (statusEl) statusEl.textContent = "Ansicht: " + c.name;
    });
  });

  /* ---------- Suche ---------- */
  var suggestions = [];
  var activeIdx = -1;

  function findMatches(q) {
    var nq = norm(q);
    if (!nq) return [];
    var starts = [], contains = [], other = [];
    state.list.forEach(function (item) {
      var n = item.normName;
      if (n.indexOf(nq) === 0) starts.push(item);
      else if (n.indexOf(nq) > 0) contains.push(item);
      else if (item.normExtra.indexOf(nq) >= 0) other.push(item);
    });
    var byName = function (a, b) { return a.meta.name.localeCompare(b.meta.name, "de"); };
    return starts.sort(byName).concat(contains.sort(byName), other.sort(byName)).slice(0, 8);
  }

  function renderSuggestions() {
    suggestList.innerHTML = "";
    if (!suggestions.length) {
      if (searchInput.value.trim()) {
        var li = document.createElement("li");
        li.className = "geo-globe-suggest-empty";
        li.textContent = "Kein Land gefunden";
        suggestList.appendChild(li);
        suggestList.hidden = false;
      } else {
        suggestList.hidden = true;
      }
      searchInput.setAttribute("aria-expanded", String(!suggestList.hidden));
      return;
    }
    suggestions.forEach(function (item, i) {
      var li = document.createElement("li");
      li.id = "geo-globe-opt-" + i;
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", i === activeIdx ? "true" : "false");
      li.className = "geo-globe-suggest-item" + (i === activeIdx ? " is-active" : "");
      li.innerHTML = '<span>' + escapeHtml(item.meta.name) + '</span><small>' + escapeHtml(item.meta.kontinent) + '</small>';
      li.addEventListener("mousedown", function (ev) { ev.preventDefault(); });
      li.addEventListener("click", function () { chooseSuggestion(i); });
      suggestList.appendChild(li);
    });
    suggestList.hidden = false;
    searchInput.setAttribute("aria-expanded", "true");
    if (activeIdx >= 0) searchInput.setAttribute("aria-activedescendant", "geo-globe-opt-" + activeIdx);
    else searchInput.removeAttribute("aria-activedescendant");
  }

  function closeSuggestions() {
    suggestList.hidden = true;
    searchInput.setAttribute("aria-expanded", "false");
    searchInput.removeAttribute("aria-activedescendant");
    activeIdx = -1;
  }

  function chooseSuggestion(i) {
    var item = suggestions[i];
    if (!item) return;
    searchInput.value = item.meta.name;
    closeSuggestions();
    continentBtns.forEach(function (b) { b.classList.remove("is-active"); });
    selectFeature(item.feature, true);
  }

  searchInput.addEventListener("input", function () {
    suggestions = findMatches(searchInput.value);
    activeIdx = suggestions.length ? 0 : -1;
    renderSuggestions();
  });
  searchInput.addEventListener("focus", function () {
    if (searchInput.value.trim()) { suggestions = findMatches(searchInput.value); renderSuggestions(); }
  });
  searchInput.addEventListener("keydown", function (ev) {
    if (ev.key === "ArrowDown") {
      ev.preventDefault();
      if (suggestList.hidden) { suggestions = findMatches(searchInput.value); }
      if (suggestions.length) activeIdx = (activeIdx + 1) % suggestions.length;
      renderSuggestions();
    } else if (ev.key === "ArrowUp") {
      ev.preventDefault();
      if (suggestions.length) activeIdx = (activeIdx - 1 + suggestions.length) % suggestions.length;
      renderSuggestions();
    } else if (ev.key === "Enter") {
      ev.preventDefault();
      if (!suggestions.length) { suggestions = findMatches(searchInput.value); activeIdx = 0; }
      if (suggestions.length) chooseSuggestion(activeIdx >= 0 ? activeIdx : 0);
    } else if (ev.key === "Escape") {
      closeSuggestions();
    }
  });
  document.addEventListener("click", function (ev) {
    if (!ev.target.closest(".geo-globe-search")) closeSuggestions();
  });

  /* ---------- Laden ---------- */
  setAutoRotate(state.autoRotate);
  resize();
  window.addEventListener("resize", resize);

  Promise.all([
    fetch("data/countries-110m.json").then(function (r) { if (!r.ok) throw new Error("countries-110m.json " + r.status); return r.json(); }),
    fetch("data/countries-de.json?v=globus3").then(function (r) { if (!r.ok) throw new Error("countries-de.json " + r.status); return r.json(); })
  ]).then(function (res) {
    var topo = res[0];
    state.meta = res[1].laender || res[1];
    state.features = topojson.feature(topo, topo.objects.countries).features;
    state.features.forEach(function (f) {
      var m = state.meta[keyOf(f)];
      state.byKey[keyOf(f)] = f;
      if (m) {
        state.list.push({
          feature: f, meta: m, key: keyOf(f),
          normName: norm(m.name),
          normExtra: norm([m.nameEn, m.hauptstadt, m.kontinent].join(" "))
        });
      }
    });
    state.ready = true;
    renderInitial();
    resize();
    root.setAttribute("data-globe-ready", "true");
    root.setAttribute("data-globe-count", String(state.list.length));
  }).catch(function (err) {
    console.error("Globus konnte nicht geladen werden:", err);
    if (statusEl) statusEl.textContent = "Die Globus-Daten konnten nicht geladen werden.";
  });

  // Für Tests/Debugging
  window.__geoGlobe = {
    state: state,
    keyOf: keyOf,
    project: function (lonlat) { return projection(lonlat); },
    focusPoint: function (key) { var f = state.byKey[key]; return f ? focusPoint(f) : null; },
    featurePoint: function (key) {
      var f = state.byKey[key];
      if (!f) return null;
      return projection(d3.geoCentroid(f));
    },
    visible: function (key) {
      var f = state.byKey[key];
      if (!f) return false;
      var c = d3.geoCentroid(f);
      var center = [-state.rotation[0], -state.rotation[1]];
      return d3.geoDistance(c, center) < Math.PI / 2 - 0.05;
    }
  };
})();
