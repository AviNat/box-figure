/*
 * BoxFigure 1.1.0 -a box (cuboid) drawn in 3D or as its net, in plain SVG, for Moodle questions and any page.
 *
 *   BoxFigure.draw("divId", config)   - draws into the div (an id or the element itself, e.g. a table cell);
 *                                       returns a handle: turn("L"|"R"|"U"|"D"), setView(v), reset(), getState()
 *
 * In a Moodle question (Formulas; several on one page, each with its own id):
 *   <div id="boxA-{mb}"></div>
 *   <script src="https://.../box-figure.js?v=1.1.0"></script>
 *   <script>BoxFigure.draw("boxA-{mb}", { a: {a}, b: {b}, h: {h}, controls: true,
 *     lang: <span class="multilang" lang="he">"he"</span><span class="multilang" lang="ar">"ar"</span> });</script>
 *   (the builder box-figure-builder.html writes this code)
 *
 * config (every option has a default):
 *   type      "box"        "box" (3D drawing) or "net"
 *   a, b, h   5, 3, 2      length (front edge), width / depth (side edge), height
 *   labels    "{#}"        { a: "a = {#} [u]", b: "?", h: "x" } - the text by each size; "" hides it. In the text
 *                          (as in GeoLib's labels): {#} the size's value, {#.1} with 1 decimal (.0, .2 ...),
 *                          [u] the units. A size with no label gets "{#}", or "{#} [u]" when units are set.
 *   units     ""           "m", "cm" or "mm" - written in the label's language (he: מ׳ ס״מ מ״מ, ar: م سم ملم, en: m cm mm);
 *                          any other text is written as it is
 *   colors    box "single", net "pairs" - "pairs": a x h faces blue, b x h pink, a x b green (the same in both types)
 *   face, edge, text       "#f2e4e0", "#8b3a1a", "#b5603c" - the colours for colors:"single"
 *   dashed    true         box: draw the hidden edges dashed
 *   angA, angB, depth  -17, 43, 0.78  box: screen angle of the a edge and of the b edge (degrees), shortening of b
 *   unit      30           box: px per unit of length
 *   size      380          net: px of the net's longer side
 *   fontSize  18
 *   controls  false        box: show the view controls - arrows that turn the box 90 degrees and view buttons
 *   views     ["iso","front","side","top"]  the view buttons (with controls); one view = no buttons
 *   view      "iso"        the first view: "iso" (3D), "front", "side", "top" (projections)
 *   turns     ""           turns before the first drawing, e.g. "RU" (L R U D)
 *   animate   true         turn smoothly (300 ms)
 *   lang      the page's   "he", "ar" or "en" - the language of the controls and the units; in Moodle give it through the multilang
 *                          filter (above) - the page's lang attribute is only the fallback
 */
(function (global) {
  "use strict";
  var VERSION = "1.1.0";
  if (global.BoxFigure && global.BoxFigure.version === VERSION) return;

  var NS = "http://www.w3.org/2000/svg";
  /* Arabic: to be checked by a teacher */
  var TEXT = {
    he: { iso: "3D", front: "חזית", side: "צד", top: "על", reset: "איפוס",
          L: "סובב שמאלה", R: "סובב ימינה", U: "סובב למעלה", D: "סובב למטה", views: "מבט" },
    ar: { iso: "3D", front: "أماميّ", side: "جانبيّ", top: "علويّ", reset: "إعادة",
          L: "تدوير لليسار", R: "تدوير لليمين", U: "تدوير للأعلى", D: "تدوير للأسفل", views: "منظر" },
    en: { iso: "3D", front: "Front", side: "Side", top: "Top", reset: "Reset",
          L: "Turn left", R: "Turn right", U: "Turn up", D: "Turn down", views: "View" }
  };
  /* the units (Arabic: to be checked by a teacher) */
  var UNITS = {
    he: { m: "מ׳", cm: "ס״מ", mm: "מ״מ" },
    ar: { m: "م", cm: "سم", mm: "ملم" },
    en: { m: "m", cm: "cm", mm: "mm" }
  };
  /* a label's text: {#} / {#.n} the size, [u] the units (pure, for tests) */
  function labelText(tpl, value, unitName) {
    return String(tpl).replace(/\{#(?:\.(\d+))?\}/g, function (m, d) {
      return d !== undefined ? Number(value).toFixed(+d) : String(Math.round(value * 1000) / 1000);
    }).replace(/\[u\]/g, unitName || "").replace(/\s+$/, "");
  }
  function unitName(units, lang) {
    if (!units) return "";
    var t = UNITS[lang] || UNITS.he;
    return t[units] || String(units);
  }
  var PAIRS = { ah: { fill: "#a9b9ef", edge: "#3346c9" }, bh: { fill: "#ffc2cf", edge: "#e8204a" },
                ab: { fill: "#d3e2b6", edge: "#6b9a1f" } };
  var DEF = { type: "box", a: 5, b: 3, h: 2, labels: null, colors: null, face: "#f2e4e0", edge: "#8b3a1a", text: "#b5603c",
              dashed: true, angA: -17, angB: 43, depth: 0.78, unit: 30, size: 380, fontSize: 18, controls: false,
              views: ["iso", "front", "side", "top"], view: "iso", turns: "", animate: true, lang: null, units: "" };

  /* ---------- pure geometry (no DOM) ---------- */
  var I3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  function mul(A, B) {
    var C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], i, j, k;
    for (i = 0; i < 3; i++) for (j = 0; j < 3; j++) for (k = 0; k < 3; k++) C[i][j] += A[i][k] * B[k][j];
    return C;
  }
  function apply(M, v) { return [0, 1, 2].map(function (i) { return M[i][0] * v[0] + M[i][1] * v[1] + M[i][2] * v[2]; }); }
  function rot(axis, deg) {                     /* rotation about a world axis: 0 = x, 2 = z */
    var t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
    if (axis === 0) return [[1, 0, 0], [0, c, -s], [0, s, c]];
    if (axis === 1) return [[c, 0, s], [0, 1, 0], [-s, 0, c]];
    return [[c, -s, 0], [s, c, 0], [0, 0, 1]];
  }
  function roundM(M) { return M.map(function (r) { return r.map(function (x) { return Math.round(x); }); }); }
  /* the turns: R brings the front face to the right, U brings the front face to the top */
  var TURN = { R: [2, 90], L: [2, -90], U: [0, -90], D: [0, 90] };

  /* screen rows of the projection: sx = row1 . p, sy = row2 . p (y down) */
  function rows(view, o) {
    var U = o.unit, r = Math.PI / 180;
    if (view === "front") return [[U, 0, 0], [0, 0, -U]];
    if (view === "side") return [[0, U, 0], [0, 0, -U]];
    if (view === "top") return [[U, 0, 0], [0, -U, 0]];
    return [[Math.cos(o.angA * r) * U, Math.cos(o.angB * r) * U * o.depth, 0],
            [-Math.sin(o.angA * r) * U, -Math.sin(o.angB * r) * U * o.depth, -U]];
  }
  function cross(u, v) { return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; }
  function dot(u, v) { return u[0] * v[0] + u[1] * v[1] + u[2] * v[2]; }

  /* the box: corner index = 4x + 2y + z (bits), faces and edges with their body axes */
  var FACES = [], EDGES = [];
  (function () {
    var cyc = [[0, 0], [1, 0], [1, 1], [0, 1]];
    [0, 1, 2].forEach(function (ax) {
      var o = [0, 1, 2].filter(function (q) { return q !== ax; });
      [0, 1].forEach(function (s) {
        var n = [0, 0, 0]; n[ax] = s ? 1 : -1;
        FACES.push({ ax: ax, s: s, n: n, c: cyc.map(function (pq) {
          var bits = [0, 0, 0]; bits[ax] = s; bits[o[0]] = pq[0]; bits[o[1]] = pq[1];
          return bits[0] * 4 + bits[1] * 2 + bits[2];
        }) });
      });
      cyc.forEach(function (pq) {
        var b0 = [0, 0, 0]; b0[o[0]] = pq[0]; b0[o[1]] = pq[1];
        var b1 = b0.slice(); b1[ax] = 1;
        EDGES.push({ ax: ax, p: b0[0] * 4 + b0[1] * 2 + b0[2], q: b1[0] * 4 + b1[1] * 2 + b1[2],
                     f: [{ ax: o[0], s: pq[0] }, { ax: o[1], s: pq[1] }] });   /* the 2 faces that meet at the edge */
      });
    });
  })();
  function faceIndex(ax, s) { return ax * 2 + s; }

  /* everything needed to draw one frame */
  function project(o, R, view) {
    var rw = rows(view, o), d = cross(rw[0], rw[1]);
    var dim = [o.a, o.b, o.h];
    var pts = [], k;
    for (k = 0; k < 8; k++) {
      var body = [((k >> 2) & 1) - 0.5, ((k >> 1) & 1) - 0.5, (k & 1) - 0.5].map(function (t, i) { return t * dim[i]; });
      var w = apply(R, body);
      pts.push([dot(rw[0], w), dot(rw[1], w)]);
    }
    var len = Math.sqrt(dot(d, d)) || 1;
    var vis = FACES.map(function (f) { return dot(apply(R, f.n), d) / len < -1e-6; });
    var edges = EDGES.map(function (e) {
      var nv = e.f.filter(function (f) { return vis[faceIndex(f.ax, f.s)]; }).length;
      var P = pts[e.p], Q = pts[e.q];
      return { ax: e.ax, p: e.p, q: e.q, nv: nv, len: Math.sqrt((P[0] - Q[0]) * (P[0] - Q[0]) + (P[1] - Q[1]) * (P[1] - Q[1])) };
    });
    return { pts: pts, vis: vis, edges: edges, rows: rw };
  }
  /* the edge that carries the label of each size: on the outline, low and to the left */
  function labelEdges(fr) {
    var cx = 0, cy = 0;
    fr.pts.forEach(function (p) { cx += p[0] / 8; cy += p[1] / 8; });
    return [0, 1, 2].map(function (ax) {
      var best = null, bs = -Infinity;
      fr.edges.forEach(function (e) {
        if (e.ax !== ax || e.nv !== 1 || e.len < 2) return;
        var P = fr.pts[e.p], Q = fr.pts[e.q], mx = (P[0] + Q[0]) / 2, my = (P[1] + Q[1]) / 2;
        var s = (my - cy) - 0.35 * (mx - cx);
        if (s > bs + 1e-6) { bs = s; best = { e: e, mx: mx, my: my, cx: cx, cy: cy }; }
      });
      return best;
    });
  }

  /* ---------- view ---------- */
  function el(parent, name, at, txt) {
    var e = document.createElementNS(NS, name);
    for (var k in at) e.setAttribute(k, at[k]);
    if (txt !== undefined) e.textContent = txt;
    parent.appendChild(e);
    return e;
  }
  /* a label, always left to right ("a = 5 ס״מ"); anchor "middle" or "right" (the text ends at x) */
  function label(svg, at, txt, anchor) {
    at["text-anchor"] = anchor === "right" ? "end" : "middle";
    at.direction = "ltr";
    return el(svg, "text", at, txt);
  }
  function pageLang() {
    var l = (document.documentElement.getAttribute("lang") || "he").slice(0, 2).toLowerCase();
    return TEXT[l] ? l : "he";
  }
  function fail(host, msg) {
    console.error("BoxFigure: " + msg);
    if (host) host.textContent = "BoxFigure: " + msg;
    return null;
  }

  function faceColor(o, ax) {
    if (o.colors !== "pairs") return { fill: o.face, edge: o.edge };
    return ax === 1 ? PAIRS.ah : ax === 0 ? PAIRS.bh : PAIRS.ab;   /* normal along y: a x h; along x: b x h; along z: a x b */
  }

  function drawBox(svg, o, R, view, showLabels, frame) {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    var fr = project(o, R, view), P = fr.pts;
    var b = frame || bbox(P);
    svg.setAttribute("viewBox", b.x + " " + b.y + " " + b.w + " " + b.h);
    svg.setAttribute("width", Math.round(b.w));
    var edgeCol = o.colors === "pairs" ? "#444" : o.edge;
    FACES.forEach(function (f, i) {
      if (!fr.vis[i]) return;
      var c = faceColor(o, f.ax);
      el(svg, "polygon", { points: f.c.map(function (k) { return P[k][0] + "," + P[k][1]; }).join(" "),
        fill: c.fill, "fill-opacity": o.colors === "pairs" ? 0.85 : (f.ax === 2 ? 0.5 : 0.75) });
    });
    function line(e, dash) {
      var a = { x1: P[e.p][0], y1: P[e.p][1], x2: P[e.q][0], y2: P[e.q][1], stroke: edgeCol, "stroke-width": 1.6, "stroke-linecap": "round" };
      if (dash) a["stroke-dasharray"] = "6 5";
      el(svg, "line", a);
    }
    /* in a projection the hidden edges lie under the outline: not drawn */
    if (o.dashed && view === "iso") fr.edges.forEach(function (e) { if (e.nv === 0 && e.len > 1) line(e, true); });
    fr.edges.forEach(function (e) { if (e.nv > 0 && e.len > 1) line(e, false); });
    if (!showLabels) return fr;
    var texts = [o.labels.a, o.labels.b, o.labels.h];
    labelEdges(fr).forEach(function (L, ax) {
      if (!L || !texts[ax]) return;
      var A = P[L.e.p], B = P[L.e.q], ex = B[0] - A[0], ey = B[1] - A[1], n = Math.sqrt(ex * ex + ey * ey);
      var px = -ey / n, py = ex / n;
      if (px * (L.mx - L.cx) + py * (L.my - L.cy) < 0) { px = -px; py = -py; }
      var off = o.fontSize * 0.9 + Math.abs(px) * o.fontSize * 0.3 * String(texts[ax]).length;
      var col = o.colors === "pairs" ? labelColor(ax) : o.text;
      label(svg, { x: L.mx + px * off, y: L.my + py * off + o.fontSize * 0.35,
        "font-size": o.fontSize, fill: col, "data-size": "abh".charAt(ax) }, texts[ax], "middle");
    });
    return fr;
  }
  function labelColor(ax) { return ax === 0 ? PAIRS.ab.edge : PAIRS.bh.edge; }
  function bbox(P) {
    var xs = P.map(function (p) { return p[0]; }), ys = P.map(function (p) { return p[1]; }), M = 40;
    var x0 = Math.min.apply(null, xs) - M, y0 = Math.min.apply(null, ys) - M;
    return { x: x0, y: y0, w: Math.max.apply(null, xs) - x0 + M, h: Math.max.apply(null, ys) - y0 + M };
  }
  /* a fixed frame for every turn and view, so the drawing and the buttons do not jump */
  /* the 24 positions the turns can reach */
  var ALL = (function () {
    var list = [I3], seen = {}, i;
    seen[JSON.stringify(I3)] = true;
    for (i = 0; i < list.length; i++) {
      Object.keys(TURN).forEach(function (c) {
        var M = roundM(mul(rot(TURN[c][0], TURN[c][1]), list[i])), key = JSON.stringify(M);
        if (!seen[key]) { seen[key] = true; list.push(M); }
      });
    }
    return list;
  })();
  /* the largest drawing over every position and view (the half-way frames of a turn may cross into the margin) */
  function fixedFrame(o) {
    var hw = 0, hh = 0, M = 40;
    o.views.forEach(function (v) {
      ALL.forEach(function (R) {
        project(o, R, v).pts.forEach(function (p) { hw = Math.max(hw, Math.abs(p[0])); hh = Math.max(hh, Math.abs(p[1])); });
      });
    });
    return { x: -hw - M, y: -hh - M, w: 2 * (hw + M), h: 2 * (hh + M) };
  }

  function drawNet(svg, o) {
    var a = o.a, b = o.b, h = o.h, M = 40, fs = o.fontSize * 1.3;
    var U = o.size / Math.max(2 * a + 2 * b, h + 2 * b);
    var W = (2 * a + 2 * b) * U + 2 * M, H = (h + 2 * b) * U + 2 * M;
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.setAttribute("width", Math.round(W));
    var single = o.colors !== "pairs";
    function col(k) { return single ? { fill: o.face, edge: o.edge } : PAIRS[k]; }
    function rect(x, y, w, v, c) {
      el(svg, "rect", { x: M + x * U, y: M + (y + b) * U, width: w * U, height: v * U, fill: c.fill, stroke: c.edge, "stroke-width": 1.3 });
    }
    rect(0, 0, b, h, col("bh"));
    rect(b + a, 0, b, h, col("bh"));
    rect(b, 0, a, h, col("ah"));
    rect(2 * b + a, 0, a, h, col("ah"));
    rect(b, -b, a, b, col("ab"));
    rect(b, h, a, b, col("ab"));
    var tA = single ? o.text : PAIRS.ab.edge, tB = single ? o.text : PAIRS.bh.edge;
    if (o.labels.a) label(svg, { x: M + (b + a / 2) * U, y: M - 10, "font-size": fs, fill: tA, "data-size": "a" }, o.labels.a, "middle");
    if (o.labels.h) label(svg, { x: M - 8, y: M + (b + h / 2) * U + fs * 0.35, "font-size": fs, fill: tB, "data-size": "h" }, o.labels.h, "right");
    if (o.labels.b) label(svg, { x: M + (b + a + b / 2) * U, y: M + (b + h) * U + fs * 1.1, "font-size": fs, fill: tB, "data-size": "b" }, o.labels.b, "middle");
  }

  /* ---------- controls ---------- */
  function button(parent, txt, title, onClick) {
    var bt = document.createElement("button");
    bt.type = "button";
    bt.textContent = txt;
    bt.title = title;
    bt.setAttribute("aria-label", title);
    bt.style.cssText = "font:15px Arial,sans-serif;min-width:34px;height:32px;padding:0 8px;margin:0;border:1px solid #b9c0cc;" +
      "border-radius:6px;background:#fff;color:#222;cursor:pointer;";
    bt.addEventListener("click", function (ev) { ev.preventDefault(); onClick(); });
    parent.appendChild(bt);
    return bt;
  }

  function draw(hostOrId, config) {
    var host = typeof hostOrId === "string" ? document.getElementById(hostOrId) : hostOrId;
    if (!host) return fail(null, "no element with id \"" + hostOrId + "\"");
    var o = {}, k;
    for (k in DEF) o[k] = DEF[k];
    for (k in (config || {})) if (config[k] !== undefined) o[k] = config[k];
    o.a = Number(o.a); o.b = Number(o.b); o.h = Number(o.h);
    if (!(o.a > 0 && o.b > 0 && o.h > 0)) return fail(host, "a, b and h must be positive numbers");
    if (o.type !== "box" && o.type !== "net") return fail(host, "type must be \"box\" or \"net\"");
    if (!o.colors) o.colors = o.type === "net" ? "pairs" : "single";
    var lang = o.lang && TEXT[o.lang] ? o.lang : pageLang(), T = TEXT[lang];
    var lb = o.labels || {}, un = unitName(o.units, lang), dflt = o.units ? "{#} [u]" : "{#}";
    o.labels = {};
    ["a", "b", "h"].forEach(function (k) { o.labels[k] = labelText(lb[k] !== undefined && lb[k] !== null ? lb[k] : dflt, o[k], un); });
    o.views = (o.views || ["iso"]).filter(function (v) { return v === "iso" || v === "front" || v === "side" || v === "top"; });
    if (!o.views.length) o.views = ["iso"];
    if (o.views.indexOf(o.view) < 0) o.view = o.views[0];

    while (host.firstChild) host.removeChild(host.firstChild);
    var wrap = document.createElement("div");
    wrap.style.cssText = "text-align:center;max-width:100%;";
    host.appendChild(wrap);
    var svg = document.createElementNS(NS, "svg");
    svg.setAttribute("direction", "ltr");
    svg.setAttribute("font-family", "Arial, Helvetica, sans-serif");
    svg.setAttribute("style", "max-width:100%;height:auto;display:block;margin:auto;overflow:visible;");
    wrap.appendChild(svg);

    if (o.type === "net") { drawNet(svg, o); return { version: VERSION, getState: function () { return { type: "net" }; } }; }

    var R = I3, view = o.view, busy = false;
    String(o.turns || "").toUpperCase().split("").forEach(function (c) { if (TURN[c]) R = roundM(mul(rot(TURN[c][0], TURN[c][1]), R)); });
    var R0 = R;
    var frame = o.controls ? fixedFrame(o) : null;
    function redraw(labels) { drawBox(svg, o, R, view, labels, frame); }
    redraw(true);

    var viewBtns = {};
    function markViews() {
      Object.keys(viewBtns).forEach(function (v) {
        viewBtns[v].style.background = v === view ? "#e3eafc" : "#fff";
        viewBtns[v].style.borderColor = v === view ? "#3346c9" : "#b9c0cc";
        viewBtns[v].setAttribute("aria-pressed", v === view ? "true" : "false");
      });
    }
    function turn(c) {
      c = String(c).toUpperCase();
      if (!TURN[c] || busy) return;
      var ax = TURN[c][0], deg = TURN[c][1], start = R;
      var done = function () { R = roundM(mul(rot(ax, deg), start)); busy = false; redraw(true); };
      if (!o.animate || !global.requestAnimationFrame) { done(); return; }
      busy = true;
      redraw(false);
      var t0 = null;
      function step(ts) {
        if (t0 === null) t0 = ts;
        var t = Math.min(1, (ts - t0) / 300);
        if (t >= 1) { done(); return; }
        var e = t * t * (3 - 2 * t);
        R = mul(rot(ax, deg * e), start);
        redraw(false);
        global.requestAnimationFrame(step);
      }
      global.requestAnimationFrame(step);
    }
    function setView(v) { if (o.views.indexOf(v) < 0 || busy) return; view = v; markViews(); redraw(true); }
    function reset() { if (busy) return; R = R0; view = o.view; markViews(); redraw(true); }

    if (o.controls) {
      var bar = document.createElement("div");
      bar.setAttribute("dir", "ltr");
      bar.style.cssText = "display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:14px;margin-top:6px;";
      wrap.appendChild(bar);
      /* the arrows as a cross, the reset in the middle */
      var pad = document.createElement("div");
      pad.style.cssText = "display:grid;grid-template-columns:repeat(3,36px);grid-template-rows:repeat(3,34px);gap:2px;justify-items:center;align-items:center;";
      bar.appendChild(pad);
      [["", null], ["\u25B2", "U"], ["", null], ["\u25C0", "L"], ["\u21BA", "reset"], ["\u25B6", "R"], ["", null], ["\u25BC", "D"], ["", null]]
        .forEach(function (c) {
          if (!c[1]) { pad.appendChild(document.createElement("span")); return; }
          var bt = button(pad, c[0], T[c[1]], c[1] === "reset" ? reset : function () { turn(c[1]); });
          bt.style.minWidth = "34px"; bt.style.padding = "0";
          bt.setAttribute("data-turn", c[1]);
        });
      if (o.views.length > 1) {
        var vb = document.createElement("div");
        vb.setAttribute("dir", T === TEXT.en ? "ltr" : "rtl");
        vb.setAttribute("role", "group");
        vb.setAttribute("aria-label", T.views);
        vb.style.cssText = "display:flex;flex-wrap:wrap;gap:4px;justify-content:center;";
        bar.appendChild(vb);
        o.views.forEach(function (v) {
          viewBtns[v] = button(vb, T[v], T[v], function () { setView(v); });
          viewBtns[v].setAttribute("data-view", v);
        });
        markViews();
      }
    }
    return {
      version: VERSION, turn: turn, setView: setView, reset: reset,
      getState: function () { return { type: "box", view: view, R: R.map(function (r) { return r.slice(); }) }; }
    };
  }

  var api = { version: VERSION, draw: draw, _project: project, _labelEdges: labelEdges, _rot: rot, _mul: mul, _roundM: roundM,
              _labelText: labelText, _unitName: unitName };
  global.BoxFigure = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
