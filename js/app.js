/* Pick the Breakthrough. Live mode talks to the Netlify functions in /api. If they are not reachable
   (GitHub Pages, opening index.html from disk) it falls back to clearly labelled demo data. */
(function () {
  "use strict";
  var D = window.PTB_DATA, C = window.PTB_CONFIG || {};
  var LSK = "ptb.v1";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  /* ---------- helpers ---------- */
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
  function uid() { var a = new Uint8Array(12); (window.crypto || {}).getRandomValues ? crypto.getRandomValues(a) : a.forEach(function (_, i) { a[i] = Math.random() * 256; }); return Array.prototype.map.call(a, function (x) { return ("0" + x.toString(16)).slice(-2); }).join(""); }
  var nfEUR = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" });
  function eur(n) { return nfEUR.format(n); }
  function num(n, dp) { dp = dp == null ? 2 : dp; return Number(n).toLocaleString("en-IE", { minimumFractionDigits: dp, maximumFractionDigits: dp }); }
  function sgn(n, dp) { return (n >= 0 ? "+" : "−") + num(Math.abs(n), dp == null ? 2 : dp); }
  function fm(n) { return '<span class="fm">' + eur(n) + '<sup class="badge fantasy" style="margin-left:6px;font-size:9px">fantasy</sup></span>'; }
  function isPh(v) { return /^\[.*\]$/.test(String(v || "")); }
  function dstr(t, withTime) {
    var d = new Date(t);
    return withTime ? d.toLocaleTimeString("en-IE", { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString("en-IE", { day: "numeric", month: "short", year: "numeric" });
  }

  /* ---------- state ---------- */
  function load() {
    var d = { pid: uid(), name: "Player", cash: D.start_cash, hold: {}, log: [], removed: [], over: {}, added: [], manual: [], consent: null, token: "", ui: { range: "1M", group: "All" } };
    try { var s = JSON.parse(localStorage.getItem(LSK) || "null"); if (s) for (var k in s) d[k] = s[k]; } catch (e) {}
    return d;
  }
  var S = load();
  function save() { try { localStorage.setItem(LSK, JSON.stringify(S)); } catch (e) {} }

  /* ---------- demo price helpers (only used when no live quote exists) ---------- */
  function hash(str) { var h = 1779033703 ^ str.length; for (var i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); } return h >>> 0; }
  function rng(seed) { var a = hash(seed); return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  var RANGE = { USD: [4, 320], EUR: [5, 220], GBX: [150, 3200], SEK: [40, 900], KRW: [20000, 600000], CNY: [8, 320], HKD: [4, 160], JPY: [900, 9000], AUD: [2, 40] };
  var CCYMAP = { "NYSE": "USD", "NASDAQ": "USD", "Nasdaq": "USD", "NYSE American": "USD", "OTC": "USD", "US OTC": "USD", "Xetra": "EUR", "XTRA": "EUR", "Euronext Paris": "EUR", "Borsa Italiana": "EUR", "London Stock Exchange": "GBX", "LSE": "GBX", "Nasdaq Stockholm": "SEK", "Nasdaq First North Stockholm": "SEK", "KRX": "KRW", "SZSE": "CNY", "SSE STAR": "CNY", "HKEX": "HKD", "SEHK": "HKD", "TSE": "JPY", "ASX": "AUD" };
  function demoQuote(c) {
    var r = rng("p:" + c.id), rg = RANGE[c.ccy] || [5, 200];
    var p = Math.exp(Math.log(rg[0]) + r() * (Math.log(rg[1]) - Math.log(rg[0])));
    var pct = Math.round((r() * 7.6 - 3.2) * 100) / 100; p = p < 1000 ? Math.round(p * 100) / 100 : Math.round(p);
    return { price: p, pct: pct, change: Math.round(p * pct) / 100 };
  }
  function yahooSymbol(t, e) {
    t = String(t || "").trim(); if (!t) return "";
    var m = { "Xetra": ".DE", "XTRA": ".DE", "Euronext Paris": ".PA", "Borsa Italiana": ".MI", "London Stock Exchange": ".L", "LSE": ".L", "Nasdaq Stockholm": ".ST", "Nasdaq First North Stockholm": ".ST", "KRX": ".KS", "SZSE": ".SZ", "SSE STAR": ".SS", "HKEX": ".HK", "SEHK": ".HK", "TSE": ".T", "ASX": ".AX" }[e];
    if (!m) return t;
    var b = t.replace(/\s+/g, "-"); if (m === ".HK") while (b.length < 4) b = "0" + b; return b + m;
  }

  /* ---------- live layer ---------- */
  var live = { on: false, quotes: {}, asOf: null, news: {}, tried: false };
  function api(path, opts) {
    return fetch("/api/" + path, opts).then(function (r) {
      var ct = r.headers.get("content-type") || "";
      if (!r.ok || ct.indexOf("json") < 0) throw new Error("api " + r.status);
      return r.json();
    });
  }
  function symOf(c) { return c.yahoo || yahooSymbol(c.ticker, c.exchange); }
  function nameLike(a, b) {
    var norm = function (s) { return String(s).toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(function (w) { return w.length >= 4 && !/^(inc|corp|corporation|holdings|group|limited|company|technologies|systems|energy)$/.test(w); }); };
    var A = norm(a), B = norm(b).join(" "); if (!A.length) return true;
    return A.some(function (w) { return B.indexOf(w) >= 0; });
  }
  function loadQuotes() {
    var syms = CO().filter(function (c) { return c.list === "standby" && symOf(c); }).map(symOf);
    syms = syms.filter(function (s, i) { return syms.indexOf(s) === i; });
    if (!syms.length) return Promise.resolve();
    var chunks = []; for (var i = 0; i < syms.length; i += 60) chunks.push(syms.slice(i, i + 60));
    return Promise.all(chunks.map(function (ch) { return api("quotes?symbols=" + encodeURIComponent(ch.join(","))); })).then(function (rs) {
      var got = 0;
      rs.forEach(function (r) { for (var k in r.quotes) { live.quotes[k] = r.quotes[k]; got++; } live.asOf = r.asOf; });
      live.on = got > 0; live.tried = true; paintBadge();
    }).catch(function () { live.tried = true; live.on = false; paintBadge(); });
  }
  function paintBadge() {
    var b = $(".bar .badge"); if (!b) return;
    b.className = "badge " + (live.on ? "gain" : "demo"); b.textContent = live.on ? "Live · delayed" : "Demo data";
    b.title = live.on ? "Prices from Yahoo Finance via the site's own server, usually delayed 15 minutes or more. Updated " + (live.asOf || "") : "The live backend is not reachable, so these prices are made-up demo data.";
  }
  function newsFor(c) {
    var out = D.news.filter(function (a) { return a.tags.indexOf(c.id) >= 0 && (!a.demo || !live.on); }).map(norm);
    (live.news[c.name] || []).forEach(function (it) { out.push({ id: it.link, headline: it.title, summary: "", source: it.source || "News", ts: it.date ? new Date(it.date).getTime() : Date.now(), url: it.link, tags: [c.id], demo: false }); });
    return out.sort(function (a, b) { return b.ts - a.ts; });
  }
  function norm(a) {
    var ts = a.date ? new Date(a.date + "T12:00:00Z").getTime() : Date.now() - (a.daysAgo || 0) * 86400e3;
    return { id: a.id, headline: a.headline, summary: a.summary || "", source: a.source, ts: ts, url: a.url, tags: a.tags, demo: !!a.demo, score: a.score };
  }
  function allNews() {
    var out = D.news.filter(function (a) { return !a.demo || !live.on; }).map(norm), seen = {};
    CO().forEach(function (c) { (live.news[c.name] || []).forEach(function (it) { if (seen[it.link]) { seen[it.link].tags.push(c.id); return; } seen[it.link] = { id: it.link, headline: it.title, summary: "", source: it.source || "News", ts: it.date ? new Date(it.date).getTime() : Date.now(), url: it.link, tags: [c.id], demo: false }; out.push(seen[it.link]); }); });
    return out.sort(function (a, b) { return b.ts - a.ts; });
  }
  function loadNews(list) {
    var names = list.map(function (c) { return c.name.replace(/\s*\(.*?\)\s*/g, "").trim(); });
    var todo = list.filter(function (c, i) { return !(c.name in live.news) && names.indexOf(names[i]) === i; });
    if (!todo.length || !live.on) return Promise.resolve();
    var chunks = []; for (var i = 0; i < todo.length; i += 25) chunks.push(todo.slice(i, i + 25));
    return chunks.reduce(function (p, ch) {
      return p.then(function () {
        var nm = ch.map(function (c) { return c.name.replace(/\s*\(.*?\)\s*/g, "").trim(); });
        return api("news?names=" + encodeURIComponent(nm.join("|"))).then(function (r) { ch.forEach(function (c, i) { live.news[c.name] = r.news[nm[i]] || []; }); }).catch(function () {});
      });
    }, Promise.resolve());
  }

  /* ---------- companies ---------- */
  var cache = null;
  function CO() {
    if (cache) return cache;
    cache = D.companies.concat(S.added).map(function (base) {
      var c = Object.assign({}, base, S.over[base.id] || {});
      if (c.list === "standby") {
        var q = live.quotes[symOf(c)];
        if (q && q.price != null) {
          c.price = q.price; c.change = q.change == null ? 0 : q.change; c.pct = q.pct == null ? 0 : q.pct; c.live = true;
          if (q.currency) c.ccy = q.currency === "GBp" ? "GBX" : q.currency;
          if (q.name) { if (!nameLike(c.name, q.name)) { c.needsCheck = true; c.checkWhy = "Live feed says this symbol is \u201c" + q.name + "\u201d"; } else if (c.needsCheck && !(S.over[c.id] || {}).needsCheck) { c.needsCheck = false; c.checkWhy = ""; } }
        } else if (c.price == null) { var d = demoQuote(c); c.price = d.price; c.change = d.change; c.pct = d.pct; }
      }
      return c;
    });
    return cache;
  }
  function inval() { cache = null; }
  function onBoard(c) { return S.removed.indexOf(c.id) < 0; }
  function byId(id) { return CO().filter(function (c) { return c.id === id; })[0]; }
  function eurPrice(c) { return c.price * (D.fx[c.ccy] != null ? D.fx[c.ccy] : 1); }
  function portfolioValue() { var v = S.cash; for (var id in S.hold) { var c = byId(id); if (c && c.price != null) v += S.hold[id].qty * eurPrice(c); } return v; }
  function setOver(id, patch) { S.over[id] = Object.assign({}, S.over[id] || {}, patch); inval(); save(); }
  function syncWatch() {
    if (!S.token) return;
    var w = CO().filter(function (c) { return c.list === "watching" && onBoard(c); }).map(function (c) { return { id: c.id, name: c.name, aliases: c.aliases || [], alerts: !!c.alerts }; });
    fetch("/api/watchlist", { method: "POST", headers: { "content-type": "application/json", "x-owner-token": S.token }, body: JSON.stringify(w) }).catch(function () {});
  }
  var syncT; function syncSoon() { clearTimeout(syncT); syncT = setTimeout(syncWatch, 800); }

  /* ---------- UI primitives ---------- */
  function toast(msg) { var t = document.createElement("div"); t.className = "modal"; t.setAttribute("role", "status"); t.style.cssText = "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:90;max-width:90vw;padding:12px 18px"; t.textContent = msg; document.body.appendChild(t); setTimeout(function () { t.remove(); }, 3200); }
  function modal(html, onSubmit) {
    var root = $("#modal-root"); root.innerHTML = '<div class="modal-bg" data-act="close"><form class="modal" role="dialog" aria-modal="true">' + html + "</form></div>";
    var f = $("form", root); f.addEventListener("click", function (e) { e.stopPropagation(); });
    f.addEventListener("submit", function (e) { e.preventDefault(); if (onSubmit) onSubmit(f); });
    var first = $("input,select,button", f); if (first) first.focus();
  }
  function closeModal() { $("#modal-root").innerHTML = ""; }
  function badge(t, cls) { return '<span class="badge ' + (cls || "") + '">' + esc(t) + "</span>"; }
  function pctBadge(c) { var up = c.pct >= 0; return '<span class="badge pct ' + (up ? "gain" : "loss") + '">' + sgn(c.pct) + "%</span>"; }
  function priceBlock(c) {
    var up = c.change >= 0, ccy = c.ccy === "GBX" ? "GBX (pence)" : c.ccy;
    return '<div class="price">' + num(c.price) + ' <small class="' + (up ? "up" : "down") + '">' + sgn(c.change) + '</small><span class="ccy">' + esc(ccy || "") + "</span></div>";
  }
  function article(a, opts) {
    opts = opts || {};
    var tags = (a.tags || []).map(function (id) { var c = byId(id); return c ? '<span class="tag">' + esc(c.ticker || c.name) + "</span>" : ""; }).join("");
    return '<article class="article"><h3 class="h2l">' + esc(a.headline) + "</h3>" +
      (a.summary ? '<p class="sum s3l">' + esc(a.summary) + "</p>" : "") +
      '<div class="meta"><span>' + esc(a.source) + "</span><span>" + dstr(a.ts) + "</span>" + tags +
      (a.demo ? '<span class="badge demo">Demo article</span>' : "") +
      (a.url ? ' <a href="' + esc(a.url) + '" target="_blank" rel="noopener noreferrer">Read more</a>' : "") + "</div></article>";
  }
  function miniNews(c) {
    var n = newsFor(c)[0];
    if (!n) return '<div class="news-mini muted">No matched headlines yet.</div>';
    return '<div class="news-mini"><div class="h2l">' + esc(n.headline) + "</div>" + (n.summary ? '<div class="s3l muted" style="font-size:13px;margin-top:4px">' + esc(n.summary) + "</div>" : "") +
      '<div class="meta">' + esc(n.source) + (n.score ? " | <span style='color:hsl(var(--warn))'>" + n.score + "</span>" : "") + (n.demo ? " | demo" : "") + "</div></div>";
  }
  function fantasyBanner() {
    return '<div class="banner" role="note"><span class="badge fantasy">fantasy</span><div><b>FANTASY MONEY.</b> This EUR ' + num(D.start_cash, 0) + " is not real. No real money is used, won or lost.</div></div>";
  }

  /* ---------- cards ---------- */
  function cardStandby(c) {
    var chk = c.needsCheck ? '<span class="badge check" title="' + esc(c.checkWhy || "Confirm this ticker before relying on it") + '">Needs ticker check</span>' : "";
    return '<article class="card"><div class="top"><a class="tk" href="#/stock/' + esc(c.id) + '">' + esc(c.ticker) + "</a>" + badge(c.cat) + chk + pctBadge(c) + "</div>" +
      '<p class="nm">' + esc(c.name) + " · " + esc(c.exchange) + "</p>" + (c.blurb ? '<p class="blurb h2l">' + esc(c.blurb) + "</p>" : "") +
      priceBlock(c) + '<div class="spark" data-spark="' + esc(c.id) + '"></div>' + miniNews(c) +
      '<div class="actions"><button class="btn" data-act="move" data-id="' + esc(c.id) + '">Move to Watching</button><button class="btn danger" data-act="remove" data-id="' + esc(c.id) + '">Remove</button></div></article>';
  }
  function cardWatching(c) {
    var st = c.status === "ruled-out" ? badge("Ruled out", "loss") : c.status === "unconfirmed" ? badge("Listing not confirmed" + (c.hint ? ": " + c.hint : ""), "check") : "";
    var canMove = c.ticker && c.ccy && c.status !== "ruled-out" && c.status !== "unconfirmed";
    return '<article class="card"><div class="top"><span class="tk">' + esc(c.name) + "</span>" + badge(c.cat) + "</div>" +
      '<p class="nm">Unlisted · news only ' + st + "</p>" +
      (c.note ? '<p class="blurb">' + esc(c.note) + "</p>" : "") + (c.blurb ? '<p class="blurb h2l">' + esc(c.blurb) + "</p>" : "") +
      '<p class="nm mono" style="margin-top:10px">IPO status: ' + esc(c.ipo || "None") + "</p>" +
      '<label class="toggle"><input type="checkbox" data-act="ipo" data-id="' + esc(c.id) + '"' + (c.alerts ? " checked" : "") + '> IPO alerts</label>' + miniNews(c) +
      '<div class="actions"><button class="btn" data-act="mark" data-id="' + esc(c.id) + '">Mark as listed</button>' +
      (canMove ? '<button class="btn" data-act="move" data-id="' + esc(c.id) + '">Move to Standby</button>' : "") +
      '<button class="btn danger" data-act="remove" data-id="' + esc(c.id) + '">Remove</button></div></article>';
  }

  /* ---------- views ---------- */
  var VIEWS = {};
  VIEWS.dash = function () {
    var cs = CO().filter(onBoard), sb = cs.filter(function (c) { return c.list === "standby"; }), wt = cs.filter(function (c) { return c.list === "watching"; });
    var groups = ["All"]; cs.forEach(function (c) { if (c.group && groups.indexOf(c.group) < 0) groups.push(c.group); });
    var g = S.ui.group; if (groups.indexOf(g) < 0) g = "All";
    var f = function (c) { return g === "All" || c.group === g; };
    sb = sb.filter(f).sort(function (a, b) { return a.ticker < b.ticker ? -1 : 1; }); wt = wt.filter(f);
    var chips = '<div class="chips" role="group" aria-label="Filter by category">' + groups.map(function (x) { return '<button class="chip' + (x === g ? " on" : "") + '" data-act="group" data-g="' + esc(x) + '">' + esc(x) + "</button>"; }).join("") + "</div>";
    return '<div class="headrow"><div><div class="upper eyebrow">Market board</div><h1>Dashboard</h1><p class="sub">Paper trading only · ' + (live.on ? "prices are live but delayed" : "prices are fixed demo data") + "</p></div>" +
      '<span class="badge ' + (live.on ? "gain" : "demo") + '">' + (live.on ? "Live · delayed" : "Demo data") + "</span></div>" + chips +
      '<div class="sechead"><h2>Standby</h2><span class="upper">Listed · tradable · ' + sb.length + "</span></div>" +
      (sb.length ? '<div class="grid">' + sb.map(cardStandby).join("") + "</div>" : '<div class="empty">Nothing on Standby for this filter.</div>') +
      '<div class="sechead"><h2>Watching</h2><span class="upper">Unlisted · news only · ' + wt.length + "</span></div>" +
      (wt.length ? '<div class="grid">' + wt.map(cardWatching).join("") + "</div>" : '<div class="empty">Nothing on Watching for this filter.</div>');
  };

  VIEWS.news = function () {
    var list = allNews();
    return '<div class="headrow"><div><div class="upper eyebrow">Headlines</div><h1>News</h1><p class="sub">' + (live.on ? "Latest headlines for the companies on your board, from Google News." : "Showing sourced items and demo placeholders. Live headlines load when the backend is connected.") + "</p></div></div>" +
      (list.length ? list.map(function (a) { return article(a); }).join("") : '<div class="empty">No headlines yet.</div>');
  };

  VIEWS.alerts = function () {
    var srv = (VIEWS._alerts && VIEWS._alerts.alerts) || [], st = VIEWS._alerts && VIEWS._alerts.status;
    var on = CO().filter(function (c) { return c.list === "watching" && onBoard(c) && c.alerts; });
    var rows = srv.map(function (a) { return { company: a.company, headline: a.headline, link: a.link, date: a.date, source: a.source }; })
      .concat(S.manual.map(function (a) { return { company: a.company, headline: a.headline, link: a.link, date: a.date, source: "added by you" }; }))
      .sort(function (a, b) { return new Date(b.date) - new Date(a.date); });
    var opts = CO().filter(function (c) { return c.list === "watching" && onBoard(c); }).map(function (c) { return '<option value="' + esc(c.name) + '">' + esc(c.name) + "</option>"; }).join("");
    return '<div class="headrow"><div><div class="upper eyebrow">IPO watch</div><h1>Alerts</h1><p class="sub">Headline-based IPO alerts for Watching companies. Always unconfirmed.</p></div>' +
      (S.token ? '<button class="btn pri" data-act="check">Check now</button>' : "") + "</div>" +
      (S.token ? "" : '<div class="notice">Alerts are checked daily by the server and emailed to you. To switch that on, enter your owner token on the <a href="#/admin">Admin page</a>.</div>') +
      '<div class="notice" style="border-style:solid;border-color:hsl(var(--border));background:none">' + (st ? "Last server check: " + dstr(st.lastRun, false) + " " + dstr(st.lastRun, true) + ". Companies checked: " + st.checked + ", new alerts: " + st.newAlerts + ", emails sent: " + st.emailed + (st.errors && st.errors.length ? ", failing feeds: " + st.errors.length : "") + "." : "No server check has run yet.") + " Alerts on for " + on.length + " companies. An alert is a news headline, not a filing.</div>" +
      (rows.length ? rows.map(function (a) { return '<article class="article"><h3 class="h2l">' + esc(a.headline) + '</h3><div class="meta"><span>' + esc(a.company) + "</span><span>" + dstr(a.date) + "</span><span>" + esc(a.source || "") + '</span><span class="badge check">Unconfirmed</span>' + (a.link ? ' <a href="' + esc(a.link) + '" target="_blank" rel="noopener noreferrer">Read more</a>' : "") + "</div></article>"; }).join("") : '<div class="empty">No alerts yet.</div>') +
      '<div class="sechead"><h2>Add an alert by hand</h2></div><form class="contact" data-form="manual"><label>Company<select name="co" style="padding:10px;border-radius:10px;background:hsl(var(--card));color:inherit;border:1px solid hsl(var(--input))">' + opts + '</select></label><input name="headline" placeholder="Headline" required maxlength="200"><input name="link" type="url" placeholder="Link (optional)"><button class="btn pri" style="width:max-content;padding:9px 16px">Save alert</button></form>';
  };

  VIEWS.portfolio = function () {
    var val = portfolioValue(), rows = "";
    for (var id in S.hold) {
      var c = byId(id); if (!c) continue; var h = S.hold[id], v = h.qty * eurPrice(c), gl = v - h.qty * h.avg;
      rows += "<tr><td><a href='#/stock/" + esc(id) + "'><b>" + esc(c.ticker || c.name) + "</b></a> <span class='muted'>" + esc(c.name) + "</span></td><td class='num'>" + h.qty + "</td><td class='num'>" + fm(h.avg) + "</td><td class='num'>" + fm(v) + "</td><td class='num " + (gl >= 0 ? "up" : "down") + "'>" + fm(gl) + "</td></tr>";
    }
    var log = S.log.slice(-8).reverse().map(function (l) { return "<tr><td>" + dstr(l.t) + "</td><td>" + esc(l.side) + " (fantasy)</td><td>" + esc(l.tk) + "</td><td class='num'>" + l.qty + "</td><td class='num'>" + fm(l.p) + "</td></tr>"; }).join("");
    return '<div class="headrow"><div><div class="upper eyebrow">Your game</div><h1>Portfolio</h1><p class="sub">Fantasy money only.</p></div></div>' + fantasyBanner() +
      '<div class="stat"><div class="card"><div class="upper muted">Fantasy cash</div><div class="v">' + fm(S.cash) + '</div></div><div class="card"><div class="upper muted">Fantasy portfolio value</div><div class="v">' + fm(val) + '</div></div><div class="card"><div class="upper muted">Fantasy gain or loss</div><div class="v ' + (val >= D.start_cash ? "up" : "down") + '">' + fm(val - D.start_cash) + "</div></div></div>" +
      (rows ? '<div class="tablewrap"><table><thead><tr><th>Holding</th><th class="num">Shares</th><th class="num">Avg cost</th><th class="num">Value</th><th class="num">Gain/loss</th></tr></thead><tbody>' + rows + "</tbody></table></div>" : '<div class="empty">No fantasy holdings yet. Pick a company from the list below and press Buy (fantasy).</div>') +
      (log ? '<div class="sechead"><h2>Recent fantasy trades</h2></div><div class="tablewrap"><table><thead><tr><th>Date</th><th>Side</th><th>Stock</th><th class="num">Shares</th><th class="num">Price</th></tr></thead><tbody>' + log + "</tbody></table></div>" : "") +
      pickList() + valueGraph() +
      '<p class="muted" style="font-size:12px;margin-top:16px">Prices are converted to EUR at fixed demo exchange rates, so fantasy values are approximate.</p>' +
      '<div class="actions"><button class="btn danger" data-act="reset">Reset fantasy portfolio</button></div>';
  };

  function pickList() {
    var sb = CO().filter(function (c) { return c.list === "standby" && onBoard(c); }).sort(function (a, b) { return a.name < b.name ? -1 : 1; });
    return '<div class="sechead"><h2>Pick from your Standby list</h2><span class="upper">' + sb.length + ' companies</span></div><div class="tablewrap"><table><thead><tr><th>Company</th><th>30 days</th><th class="num">Price</th><th class="num">Shares</th><th></th></tr></thead><tbody>' +
      sb.map(function (c) { return "<tr><td><a href='#/stock/" + esc(c.id) + "'><b>" + esc(c.ticker) + "</b></a> <span class='muted'>" + esc(c.name) + "</span></td><td style='width:120px'><div class='spark' data-spark='" + esc(c.id) + "'></div></td><td class='num'>" + num(c.price) + " <span class='muted'>" + esc(c.ccy === "GBX" ? "GBX" : c.ccy) + "</span></td><td class='num'><label class='sr' for='q-" + esc(c.id) + "'>Shares</label><input id='q-" + esc(c.id) + "' type='number' min='1' step='1' value='1' style='width:64px'></td><td><button class='btn pri' data-act='qbuy' data-id='" + esc(c.id) + "'>Buy (fantasy)</button></td></tr>"; }).join("") + "</tbody></table></div>";
  }
  function snapshot() {
    var day = new Date().toISOString().slice(0, 10), v = Math.round(portfolioValue() * 100) / 100; S.snap = S.snap || [];
    var last = S.snap[S.snap.length - 1];
    if (last && last.d === day) last.v = v; else S.snap.push({ d: day, v: v });
    S.snap = S.snap.slice(-400); save();
  }
  function valueGraph() {
    var sn = S.snap || [];
    if (sn.length < 2) return '<div class="sechead"><h2>Fantasy value over time</h2></div><div class="empty">The graph appears once you have two days of history. Come back tomorrow.</div>';
    return '<div class="sechead"><h2>Fantasy value over time</h2></div><div class="chart">' + drawChart({ id: "pf", name: "your fantasy portfolio" }, "1M", sn.map(function (x) { return { t: new Date(x.d + "T12:00:00Z").getTime(), p: x.v }; }), false) + "</div>";
  }
  VIEWS.lb = function () {
    var me = { id: S.pid, name: S.name, value: portfolioValue(), me: true };
    var srv = (VIEWS._lb && VIEWS._lb.players) || null, src = srv ? "Self-reported by players. Fantasy money." : "Demo players (no server connected).";
    var list = srv ? srv.map(function (p) { return { id: p.id, name: p.name, value: p.value, me: p.id === S.pid.slice(0, 6) }; }) : D.players.map(function (p) { return { name: p[0], value: p[1] }; }).concat([me]);
    if (srv && !list.some(function (p) { return p.me; })) list.push(me);
    list.sort(function (a, b) { return b.value - a.value; });
    return '<div class="lb"><div class="headrow"><div><div class="upper eyebrow">Ranking</div><h1>Leaderboard</h1><p class="sub">' + src + "</p></div></div>" + fantasyBanner() +
      '<div class="tablewrap"><table><thead><tr><th>#</th><th>Player</th><th class="num">Fantasy value</th></tr></thead><tbody>' +
      list.map(function (p, i) { return '<tr class="' + (p.me ? "me " : "") + (i < 3 ? "r" + (i + 1) : "") + '"><td>' + (i + 1) + "</td><td>" + esc(p.me ? p.name + " (you)" : p.name) + '</td><td class="num">' + fm(p.value) + "</td></tr>"; }).join("") +
      '</tbody></table></div><form class="contact" data-form="name" style="margin-top:18px"><label>Your display name<input name="n" value="' + esc(S.name) + '" maxlength="24" required></label><button class="btn pri" style="width:max-content;padding:9px 16px">Save name</button></form></div>';
  };

  /* ---------- stock page + chart ---------- */
  var chartCtx = null, stockToken = 0;
  function demoSeries(c, range) {
    var n = { "1D": 48, "1M": 30, "1Y": 120 }[range], vol = { "1D": 0.004, "1M": 0.015, "1Y": 0.03 }[range], span = { "1D": 864e5, "1M": 30 * 864e5, "1Y": 365 * 864e5 }[range];
    var r = rng("h:" + c.id + range), v = [1]; for (var i = 1; i < n; i++) v.push(v[i - 1] * (1 + (r() - 0.5) * 2 * vol));
    var k = c.price / v[n - 1], now = Date.now(), pts = [];
    for (i = 0; i < n; i++) pts.push({ t: now - span + (span * i) / (n - 1), p: v[i] * k });
    return pts;
  }
  var histCache = {};
  function sparkSvg(pts) {
    var mn = Math.min.apply(null, pts.map(function (p) { return p.p; })), mx = Math.max.apply(null, pts.map(function (p) { return p.p; })), W = 120, H = 32;
    var d = pts.map(function (p, i) { return (i ? "L" : "M") + (i / (pts.length - 1) * W).toFixed(1) + " " + (H - 2 - (p.p - mn) / (mx - mn || 1) * (H - 4)).toFixed(1); }).join(" ");
    var up = pts[pts.length - 1].p >= pts[0].p;
    return '<svg viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none" role="img" aria-label="30 day trend, ' + (up ? "up" : "down") + '"><path d="' + d + '" fill="none" stroke="' + (up ? "hsl(152 66% 48%)" : "hsl(0 76% 63%)") + '" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>';
  }
  function fillSparks() {
    var els = $$("[data-spark]"), i = 0;
    function one(el) {
      var c = byId(el.getAttribute("data-spark")); if (!c) return Promise.resolve();
      var put = function (pts) { if (pts && pts.length > 1 && el.isConnected) el.innerHTML = sparkSvg(pts); };
      if (!(live.on && symOf(c))) { put(demoSeries(c, "1M")); return Promise.resolve(); }
      if (histCache[c.id]) { put(histCache[c.id]); return Promise.resolve(); }
      return api("history?symbol=" + encodeURIComponent(symOf(c)) + "&range=1mo").then(function (r) { histCache[c.id] = r.points; put(r.points); }).catch(function () {});
    }
    function worker() { if (i >= els.length) return Promise.resolve(); return one(els[i++]).then(worker); }
    return Promise.all([worker(), worker(), worker(), worker()]);
  }
  function drawChart(c, range, pts, demo) {
    var W = 720, H = 280, L = 8, R = 8, T = 16, B = 26;
    var mn = Math.min.apply(null, pts.map(function (p) { return p.p; })), mx = Math.max.apply(null, pts.map(function (p) { return p.p; }));
    var x = function (i) { return L + (i / (pts.length - 1)) * (W - L - R); }, y = function (p) { return T + (1 - (p - mn) / (mx - mn || 1)) * (H - T - B); };
    var iMax = pts.findIndex(function (p) { return p.p === mx; }), iMin = pts.findIndex(function (p) { return p.p === mn; });
    var path = pts.map(function (p, i) { return (i ? "L" : "M") + x(i).toFixed(1) + " " + y(p.p).toFixed(1); }).join(" ");
    var up = pts[pts.length - 1].p >= pts[0].p, col = up ? "hsl(152 66% 48%)" : "hsl(0 76% 63%)";
    var withTime = range === "1D";
    chartCtx = { pts: pts, c: c, range: range };
    function dot(i, kind, color) { return '<circle class="dot" role="button" tabindex="0" aria-label="' + kind + ', ' + dstr(pts[i].t, withTime) + '" data-act="dot" data-i="' + i + '" cx="' + x(i).toFixed(1) + '" cy="' + y(pts[i].p).toFixed(1) + '" r="7" fill="' + color + '" stroke="hsl(var(--bg))" stroke-width="2"><title>' + kind + ": " + num(pts[i].p) + "</title></circle>"; }
    return '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Price chart for ' + esc(c.name) + ", range " + range + '">' +
      '<path d="' + path + " L" + x(pts.length - 1) + " " + (H - B) + " L" + x(0) + " " + (H - B) + ' Z" fill="' + col + '" opacity=".1"/><path d="' + path + '" fill="none" stroke="' + col + '" stroke-width="2"/>' +
      '<text x="' + L + '" y="12" font-size="11" fill="hsl(var(--muted-fg))" font-family="JetBrains Mono,monospace">high ' + num(mx) + "</text>" +
      '<text x="' + L + '" y="' + (H - 8) + '" font-size="11" fill="hsl(var(--muted-fg))" font-family="JetBrains Mono,monospace">' + dstr(pts[0].t, withTime) + " · low " + num(mn) + "</text>" +
      '<text x="' + (W - R) + '" y="' + (H - 8) + '" text-anchor="end" font-size="11" fill="hsl(var(--muted-fg))" font-family="JetBrains Mono,monospace">' + dstr(pts[pts.length - 1].t, withTime) + "</text>" +
      dot(iMax, "Peak", "hsl(152 66% 48%)") + (iMin !== iMax ? dot(iMin, "Trough", "hsl(0 76% 63%)") : "") + "</svg>" + (demo ? '<p class="muted" style="font-size:12px;margin:8px 0 0">Demo data. Made-up prices until the live feed is connected.</p>' : "");
  }
  function newsAround(c, t) {
    var win = 3 * 864e5, hits = newsFor(c).filter(function (n) { return Math.abs(n.ts - t) <= win; });
    return '<div class="sechead" style="margin-top:20px"><h2>News around this date</h2><span class="upper">' + dstr(t) + "</span></div>" +
      (hits.length ? hits.map(function (n) { return article(n); }).join("") : '<div class="empty">No matching news</div>') +
      '<p class="muted" style="font-size:12px">Nearby news is shown for context only. It does not mean the news caused the move.</p>';
  }
  function loadChart(c, range) {
    var tok = ++stockToken, box = $("#chartbox"); if (!box) return;
    box.innerHTML = '<p class="muted">Loading price history...</p>';
    var map = { "1D": "1d", "1M": "1mo", "1Y": "1y" }, sym = symOf(c);
    var done = function (pts, demo) {
      if (tok !== stockToken || !$("#chartbox")) return;
      if (!pts || pts.length < 2) { $("#chartbox").innerHTML = '<div class="empty">No history available</div>'; return; }
      $("#chartbox").innerHTML = drawChart(c, range, pts, demo); $("#around").innerHTML = "";
    };
    if (live.on && sym) api("history?symbol=" + encodeURIComponent(sym) + "&range=" + map[range]).then(function (r) { done(r.points, false); }).catch(function () { done(null); });
    else done(demoSeries(c, range), true);
  }
  VIEWS.stock = function (id) {
    var c = byId(id); if (!c || !onBoard(c)) return VIEWS.notfound();
    var back = '<p><a href="#/">&larr; Dashboard</a></p>';
    if (c.list === "watching") {
      var news = newsFor(c);
      return back + '<div class="headrow"><div><div class="upper eyebrow">' + esc(c.cat) + " · unlisted · news only</div><h1>" + esc(c.name) + "</h1><p class='sub'>" + esc(c.note || c.blurb || "No price. Watching companies have news only.") + "</p></div></div>" +
        '<div class="sechead"><h2>News</h2></div>' + (news.length ? news.map(function (a) { return article(a); }).join("") : '<div class="empty">No matched headlines yet.</div>');
    }
    var held = S.hold[id] ? S.hold[id].qty : 0, ccy = c.ccy === "GBX" ? "GBX (pence)" : c.ccy;
    return back + '<div class="headrow"><div><div class="upper eyebrow">' + esc(c.cat) + " · " + esc(c.exchange) + '</div><h1>' + esc(c.ticker) + " <span class='muted' style='font-weight:400'>" + esc(c.name) + "</span></h1>" +
      '<div class="price" style="font-size:34px">' + num(c.price) + ' <small class="' + (c.change >= 0 ? "up" : "down") + '">' + sgn(c.change) + " (" + sgn(c.pct) + '%)</small><span class="ccy">' + esc(ccy) + "</span></div>" +
      (c.needsCheck ? '<p class="muted" style="margin-top:6px">' + badge("Needs ticker check", "check") + " " + esc(c.checkWhy || "") + "</p>" : "") +
      (c.blurb ? '<p class="sub">' + esc(c.blurb) + "</p>" : "") + '</div><span class="badge ' + (live.on ? "gain" : "demo") + '">' + (live.on ? "Live · delayed" : "Demo data") + "</span></div>" + fantasyBanner() +
      '<div class="tradebox"><span class="muted mono">Held: ' + held + ' · 1 share ≈ ' + eur(eurPrice(c)) + ' fantasy</span><label class="sr" for="qty">Shares</label><input id="qty" type="number" min="1" step="1" value="1"><button class="btn pri" data-act="buy" data-id="' + esc(id) + '">Buy (fantasy)</button><button class="btn" data-act="sell" data-id="' + esc(id) + '">Sell (fantasy)</button></div>' +
      '<div class="chart"><div class="rng" role="group" aria-label="Range">' + ["1D", "1M", "1Y"].map(function (r) { return '<button class="btn' + (S.ui.range === r ? " on" : "") + '" data-act="range" data-r="' + r + '">' + r + "</button>"; }).join("") + '<span class="muted" style="font-size:12px;margin-left:8px">Click a dot to see news around that date</span></div><div id="chartbox"></div></div><div id="around"></div>' +
      '<div class="sechead"><h2>Latest news</h2></div>' + (newsFor(c).length ? newsFor(c).slice(0, 5).map(function (a) { return article(a); }).join("") : '<div class="empty">No matched headlines yet.</div>');
  };
  VIEWS.notfound = function () { return '<div class="empty"><h1>Page not found</h1><p>That page does not exist. <a href="#/">Back to the dashboard</a>.</p></div>'; };

  /* ---------- static pages ---------- */
  function draft() { return C.legalDraft === false ? "" : '<div class="draft">DRAFT FOR REVIEW</div>'; }
  function who() {
    return "<p>This site is run by " + esc(C.ownerName) + ", company number " + esc(C.companyNumber) + ", " + esc(C.address) + ". Contact: " + esc(C.contactEmail) + ".</p>";
  }
  VIEWS.about = function () {
    return '<div class="prose"><div class="upper eyebrow">About</div><h1>About this site</h1><p>Pick the Breakthrough is a fantasy stock game for space, defence, energy and aerospace companies. You pick like in fantasy football, with fantasy money. Nothing here is real trading.</p>' +
      "<p>It is built roughly " + esc(C.humanShare) + "% by me and " + esc(C.aiShare) + "% with AI. Prices come from Yahoo Finance through the site's own server and are delayed. News comes from Google News. News matching and IPO alerts are automated and can be wrong. When the server cannot be reached, the site shows clearly labelled demo data.</p>" +
      "<p>Some companies are private or not yet listed. They sit on the Watching list, with news only and optional IPO alerts. An IPO alert is a headline match, never a confirmation.</p></div>";
  };
  VIEWS.how = function () {
    return '<div class="prose"><div class="upper eyebrow">Guide</div><h1>How it works</h1><ol><li>Everyone starts with fantasy EUR ' + num(D.start_cash, 0) + ". It is not real money.</li><li>Standby lists listed companies you can buy and sell with fantasy money.</li><li>Watching lists unlisted companies. You only get news, and optional IPO alerts.</li><li>Search for a company at the top. The site never guesses a ticker. If there is no clear match, add it to Watching.</li><li>Open a company to see its price history. Dots mark the peak and trough. Click one to see nearby news.</li><li>Prices in other currencies are converted to EUR at fixed demo rates, so values are approximate.</li><li>The leaderboard ranks players by fantasy portfolio value. Values are self-reported.</li></ol></div>";
  };
  VIEWS.contact = function () {
    return '<div class="prose"><div class="upper eyebrow">Contact</div><h1>Contact</h1>' + draft() + who() + '<form class="contact" data-form="contact"><input name="n" placeholder="Your name" required><input name="e" type="email" placeholder="Your email" required><textarea name="m" rows="5" placeholder="Message" required></textarea><button class="btn pri" style="width:max-content;padding:9px 16px">Open in my email app</button></form><p class="muted" style="font-size:13px">This opens your own email program with the message filled in. Nothing is sent from this page.</p></div>';
  };
  VIEWS.privacy = function () {
    return '<div class="prose"><div class="upper eyebrow">Legal</div><h1>Privacy</h1>' + draft() + who() +
      "<h2>What we collect</h2><ul><li><b>In your browser only:</b> your fantasy portfolio, display name, lists and settings, stored in your browser's local storage. We cannot see it.</li><li><b>On our server:</b> your display name and fantasy value, if you open the leaderboard. A random player id, no email.</li><li><b>Visit log, only if you press Accept:</b> time, page, referrer, country, browser type and a truncated hash of your IP address (never the IP itself). Deleted after 90 days.</li></ul>" +
      "<h2>Who processes data</h2><ul><li>Netlify: hosting, server functions and storage.</li><li>Yahoo Finance and Google News: our server requests prices and headlines. No visitor data is sent to them.</li><li>Resend: sends IPO alert emails to the site owner only.</li></ul>" +
      "<h2>Your rights</h2><p>You can ask to see or delete your data, and clear your browser data at any time. Contact " + esc(C.contactEmail) + ". Under GDPR you may also complain to the Data Protection Commission.</p></div>";
  };
  VIEWS.terms = function () {
    return '<div class="prose"><div class="upper eyebrow">Legal</div><h1>Terms</h1>' + draft() + who() + "<ul><li>This is a paper-money game. No real money is used, won or lost. There are no prizes.</li><li>No real trades are made. Nothing here is financial advice or a recommendation.</li><li>Prices may be delayed or wrong. News, relevance scores and IPO alerts are automated, unconfirmed and can be wrong.</li><li>No guarantees. The site is provided as it is and may change or stop at any time.</li><li>Leaderboard values are self-reported and may not be accurate.</li></ul></div>";
  };
  VIEWS.cookies = function () {
    return '<div class="prose"><div class="upper eyebrow">Legal</div><h1>Cookies</h1>' + draft() + "<p>This site sets <b>no cookies</b>. It uses your browser's local storage for two essential things: your game state (key <span class='mono'>ptb.v1</span>) and your consent choice. There is no advertising and no third-party analytics. The visit log runs only after you press Accept.</p>" + '<div class="actions"><button class="btn" data-act="consent-reset">Change my choice</button></div></div>';
  };

  /* ---------- admin ---------- */
  VIEWS.admin = function () {
    var A = VIEWS._admin || {}, v = A.visits || [];
    var tokenForm = '<form class="contact" data-form="token"><label>Owner token<input name="t" type="password" autocomplete="off" value="' + esc(S.token) + '" placeholder="the OWNER_TOKEN you set in Netlify"></label><button class="btn pri" style="width:max-content;padding:9px 16px">Save token</button></form>';
    if (!S.token) return '<div class="prose"><div class="upper eyebrow">Owner only</div><h1>Admin</h1><p>The owner token is checked by the server. Enter it to see visitors and switch on IPO alerts.</p>' + tokenForm + "</div>";
    return '<div class="upper eyebrow">Owner only</div><h1>Admin</h1>' + tokenForm +
      '<div class="sechead"><h2>Visitors</h2><span class="upper">consent-gated · 90 days</span></div>' +
      (A.err ? '<div class="notice">' + esc(A.err) + "</div>" : "") +
      '<div class="tablewrap"><table><thead><tr><th>Time</th><th>Page</th><th>Referrer</th><th>Country</th><th>Browser</th><th>IP hash</th></tr></thead><tbody>' +
      (v.length ? v.slice(0, 100).map(function (x) { return "<tr><td>" + dstr(x.t) + " " + dstr(x.t, true) + "</td><td>" + esc(x.page) + "</td><td>" + esc(x.ref || "direct") + "</td><td>" + esc(x.country || "?") + "</td><td>" + esc(x.browser) + "</td><td class='mono'>" + esc(x.ip) + "</td></tr>"; }).join("") : "<tr><td colspan=6 class='muted'>No visits recorded yet.</td></tr>") + "</tbody></table></div>" +
      '<div class="sechead"><h2>Activity</h2></div><div class="stat"><div class="card"><div class="upper muted">Visits logged</div><div class="v">' + v.length + '</div></div><div class="card"><div class="upper muted">Fantasy trades (this browser)</div><div class="v">' + S.log.length + '</div></div><div class="card"><div class="upper muted">IPO alerts on</div><div class="v">' + CO().filter(function (c) { return c.alerts && onBoard(c); }).length + "</div></div></div>" +
      '<div class="sechead"><h2>Alerts log</h2></div><p class="muted">Every IPO alert found by the server is on the <a href="#/alerts">Alerts page</a>. Server errors from the last run: ' + esc(((A.status && A.status.errors) || []).join("; ") || "none") + "</p>" +
      '<div class="actions"><button class="btn" data-act="sync">Send my Watching list to the server now</button></div>';
  };

  /* ---------- router ---------- */
  var TITLES = { dash: "Dashboard", news: "News", alerts: "Alerts", portfolio: "Portfolio", lb: "Leaderboard", stock: "Stock", about: "About this site", how: "How it works", contact: "Contact", privacy: "Privacy", terms: "Terms", cookies: "Cookies", admin: "Admin", notfound: "Page not found" };
  var ROUTES = { "": "dash", news: "news", alerts: "alerts", portfolio: "portfolio", leaderboard: "lb", about: "about", how: "how", contact: "contact", privacy: "privacy", terms: "terms", cookies: "cookies", admin: "admin" };
  var current = { name: "dash", arg: null };
  function parse() { var h = location.hash.replace(/^#\/?/, ""), p = h.split("/"); if (p[0] === "stock" && p[1]) return { name: "stock", arg: decodeURIComponent(p[1]) }; return { name: ROUTES[p[0]] || "notfound", arg: null }; }
  function render(keepScroll) {
    inval(); current = parse();
    var y = window.scrollY;
    $("#view").innerHTML = VIEWS[current.name](current.arg);
    document.title = (TITLES[current.name] === "Stock" ? ((byId(current.arg) || {}).name || "Stock") : TITLES[current.name]) + " · Pick the Breakthrough";
    $$("nav.main a").forEach(function (a) { var k = a.getAttribute("data-nav"), on = { dash: "", news: "news", alerts: "alerts", portfolio: "portfolio", lb: "leaderboard" }[current.name] === k && ((current.name in { dash: 1, news: 1, alerts: 1, portfolio: 1, lb: 1 })); a.className = on ? "on" : ""; a.setAttribute("aria-current", on ? "page" : "false"); });
    if (current.name === "portfolio") snapshot();
    if (current.name === "dash" || current.name === "portfolio") fillSparks();
    if (current.name === "stock" && byId(current.arg) && byId(current.arg).list === "standby") loadChart(byId(current.arg), S.ui.range);
    if (keepScroll) window.scrollTo(0, y);
  }
  function route() {
    window.scrollTo(0, 0); render(); visit();
    var n = current.name;
    if (n === "news") loadNews(CO().filter(onBoard)).then(function () { if (current.name === "news") render(true); });
    if (n === "dash") loadNews(CO().filter(function (c) { return c.list === "watching" && onBoard(c); })).then(function () { if (current.name === "dash") render(true); });
    if (n === "stock" && byId(current.arg)) loadNews([byId(current.arg)]).then(function () { /* no re-render: keeps the chart */ });
    if (n === "alerts") api("alerts").then(function (r) { VIEWS._alerts = r; if (current.name === "alerts") render(true); }).catch(function () {});
    if (n === "lb") {
      var done = function () { api("leaderboard").then(function (r) { VIEWS._lb = r; if (current.name === "lb") render(true); }).catch(function () {}); };
      if (live.on) fetch("/api/leaderboard", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: S.pid, name: S.name, value: portfolioValue() }) }).then(done).catch(done); else done();
    }
    if (n === "admin" && S.token) {
      fetch("/api/visits", { headers: { "x-owner-token": S.token } }).then(function (r) { if (!r.ok) throw new Error(r.status === 401 ? "The server did not accept that token." : "Visitor log not available."); return r.json(); })
        .then(function (r) { VIEWS._admin = Object.assign(VIEWS._admin || {}, { visits: r.visits, err: "" }); }).catch(function (e) { VIEWS._admin = Object.assign(VIEWS._admin || {}, { err: String(e.message) }); })
        .then(function () { return api("alerts").then(function (r) { VIEWS._admin.status = r.status; }).catch(function () {}); }).then(function () { if (current.name === "admin") render(true); });
    }
  }
  function visit() {
    if (S.consent !== "accept" || !live.on) return;
    try { fetch("/api/visit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ page: location.hash || "#/", ref: document.referrer || "" }), keepalive: true }).catch(function () {}); } catch (e) {}
  }

  /* ---------- search ---------- */
  var qEl, rEl, qTimer, qSeq = 0;
  function localMatches(q) {
    q = q.toLowerCase(); var all = D.companies.concat(S.added).map(function (b) { return Object.assign({}, b, S.over[b.id] || {}); });
    return all.filter(function (c) { return c.name.toLowerCase().indexOf(q) >= 0 || (c.ticker || "").toLowerCase().indexOf(q) === 0 || (c.aliases || []).some(function (a) { return a.toLowerCase().indexOf(q) >= 0; }); })
      .sort(function (a, b) { return (a.name.toLowerCase().indexOf(q) === 0 ? 0 : 1) - (b.name.toLowerCase().indexOf(q) === 0 ? 0 : 1); }).slice(0, 5);
  }
  function showResults(q, local, remote) {
    var items = [], seen = {};
    local.forEach(function (c) { seen[(c.ticker || c.name).toLowerCase()] = 1; items.push({ kind: "local", id: c.id, title: c.name, sub: (c.ticker ? c.ticker + " · " + c.exchange : "unlisted") + (onBoard(c) ? " · already on your board" : "") }); });
    remote.forEach(function (m) { if (items.length >= 5) return; var dup = D.companies.concat(S.added).some(function (c) { return symOf(c).toLowerCase() === m.symbol.toLowerCase(); }); if (dup) return; items.push({ kind: "remote", m: m, title: m.name, sub: m.symbol + " · " + m.exchange }); });
    items = items.slice(0, 5);
    rEl.innerHTML = items.map(function (it, i) { return '<button type="button" data-act="pick" data-i="' + i + '"><span><b>' + esc(it.title) + "</b><br><small>" + esc(it.sub) + "</small></span></button>"; }).join("") +
      '<button type="button" data-act="none" data-q="' + esc(q) + '"><span><b>None of these</b><br><small>Add “' + esc(q) + "” to Watching (news only)</small></span></button>";
    rEl._items = items; rEl.hidden = false;
  }
  function onQuery() {
    var q = qEl.value.trim(); clearTimeout(qTimer);
    if (q.length < 2) { rEl.hidden = true; return; }
    var local = localMatches(q); showResults(q, local, []);
    if (live.on) { var my = ++qSeq; qTimer = setTimeout(function () { api("search?q=" + encodeURIComponent(q)).then(function (r) { if (my === qSeq && qEl.value.trim() === q) showResults(q, local, r.matches || []); }).catch(function () {}); }, 300); }
  }
  function addFromSearch(it) {
    rEl.hidden = true; qEl.value = "";
    if (it.kind === "local") {
      var c = D.companies.concat(S.added).filter(function (x) { return x.id === it.id; })[0];
      var i = S.removed.indexOf(c.id); if (i >= 0) { S.removed.splice(i, 1); save(); inval(); toast(c.name + " added back"); }
      return (location.hash = c.list === "standby" || (S.over[c.id] || {}).list === "standby" ? "#/stock/" + c.id : "#/"), render();
    }
    var m = it.m, id = slug(m.name); if (D.companies.concat(S.added).some(function (x) { return x.id === id; })) id += "-" + slug(m.symbol);
    S.added.push({ id: id, name: m.name, ticker: m.symbol, exchange: m.exchange, yahoo: m.symbol, ccy: "", country: "", group: "Added", cat: m.sector || "Added", list: "standby", status: "listed", needsCheck: false, blurb: "", note: "", alerts: false, ipo: "None", aliases: [] });
    save(); inval(); loadQuotes().then(function () { inval(); location.hash = "#/stock/" + id; render(); toast(m.name + " added to Standby"); });
  }
  function addUnlisted(name, note) {
    var id = "u-" + slug(name);
    var dup = D.companies.concat(S.added).filter(function (c) { return c.id === id || c.name.toLowerCase() === name.toLowerCase(); })[0];
    if (dup) { var i = S.removed.indexOf(dup.id); if (i >= 0) { S.removed.splice(i, 1); save(); inval(); } toast("Already on your board"); return render(); }
    S.added.push({ id: id, name: name, ticker: "", exchange: "", ccy: "", country: "", group: "Added", cat: "Added", list: "watching", status: "private", needsCheck: false, blurb: "", note: note || "", alerts: false, ipo: "None", aliases: [] });
    save(); inval(); location.hash = "#/"; render(); syncSoon(); toast(name + " added to Watching");
  }

  /* ---------- actions ---------- */
  function doTrade(side, id, qty) {
    var c = byId(id), p = eurPrice(c); qty = Math.floor(Number(qty));
    if (!(qty >= 1)) return toast("Enter a whole number of shares");
    var cost = qty * p, h = S.hold[id];
    modal("<h3>" + (side === "buy" ? "Buy" : "Sell") + " (fantasy)</h3><p>" + (side === "buy" ? "Buy " : "Sell ") + qty + " × " + esc(c.ticker) + " for about " + eur(cost) + ' fantasy.</p><p class="muted"><b>This uses fantasy money only.</b></p><div class="actions"><button class="btn pri" type="submit">Confirm (fantasy)</button><button class="btn" type="button" data-act="close">Cancel</button></div><p id="merr" class="down"></p>', function () {
      if (side === "buy") { if (cost > S.cash + 1e-9) return ($("#merr").textContent = "Not enough fantasy cash."); S.cash -= cost; var q0 = h ? h.qty : 0, a0 = h ? h.avg : 0; S.hold[id] = { qty: q0 + qty, avg: (q0 * a0 + cost) / (q0 + qty) }; }
      else { if (!h || h.qty < qty) return ($("#merr").textContent = "You do not hold that many shares."); S.cash += cost; h.qty -= qty; if (h.qty === 0) delete S.hold[id]; }
      S.log.push({ t: Date.now(), side: side === "buy" ? "Buy" : "Sell", tk: c.ticker, qty: qty, p: p }); snapshot(); closeModal(); toast("Done. Fantasy money only."); render(true);
      if (live.on) fetch("/api/leaderboard", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: S.pid, name: S.name, value: portfolioValue() }) }).catch(function () {});
    });
  }
  function markListed(id) {
    var c = byId(id), ex = c.exchange || (c.hint ? "" : ""), tk = c.ticker || "";
    var ccyOpts = Object.keys(D.fx).map(function (k) { return '<option' + (k === "USD" ? " selected" : "") + ">" + k + "</option>"; }).join("");
    modal("<h3>Mark " + esc(c.name) + " as listed</h3><p class='muted' style='font-size:13px'>Enter the ticker from the exchange or a search you trust. The site will not guess it. It stays flagged “Needs ticker check” until you remove the flag by checking the live name.</p><label>Ticker<input name=t value='" + esc(tk) + "' required maxlength=16></label><br><br><label>Exchange<input name=e value='" + esc(ex) + "' placeholder='e.g. NYSE, Xetra, LSE' required maxlength=40></label><br><br><label>Currency<select name=c>" + ccyOpts + '</select></label><div class="actions"><button class="btn pri" type="submit">Move to Standby</button><button class="btn" type="button" data-act="close">Cancel</button></div>', function (f) {
      var t = f.t.value.trim().toUpperCase(), e = f.e.value.trim(); if (!t || !e) return;
      setOver(id, { list: "standby", status: "listed", ticker: t, exchange: e, ccy: CCYMAP[e] || f.c.value, alerts: false, ipo: "Listed", needsCheck: true, price: undefined });
      delete S.over[id].price; save(); closeModal(); inval(); loadQuotes().then(function () { render(true); }); syncSoon(); toast(c.name + " moved to Standby");
    });
  }
  function runCheck() {
    fetch("/api/ipo-check", { method: "POST", headers: { "x-owner-token": S.token } }).then(function (r) { if (!r.ok) throw new Error("Server said " + r.status); return r.json(); })
      .then(function (r) { toast("Checked " + r.checked + " companies, " + r.newAlerts + " new alerts, " + r.emailed + " emailed"); route(); }).catch(function (e) { toast("Check failed: " + e.message); });
  }

  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-act]"); if (!t) { if (rEl && !e.target.closest(".search")) rEl.hidden = true; return; }
    var a = t.getAttribute("data-act"), id = t.getAttribute("data-id");
    if (a === "close") { if (t.tagName === "BUTTON" || e.target === t) closeModal(); return; }
    if (a === "group") { S.ui.group = t.getAttribute("data-g"); save(); render(true); }
    else if (a === "move") { var c = byId(id); setOver(id, { list: c.list === "standby" ? "watching" : "standby", alerts: c.list === "standby" ? false : false }); render(true); syncSoon(); }
    else if (a === "remove") { modal("<h3>Remove " + esc(byId(id).name) + "?</h3><p class='muted'>It leaves your board. You can search for it later to add it back.</p><div class='actions'><button class='btn pri' type='submit'>Remove</button><button class='btn' type='button' data-act='close'>Cancel</button></div>", function () { S.removed.push(id); delete S.hold[id]; save(); closeModal(); inval(); render(true); syncSoon(); }); }
    else if (a === "mark") markListed(id);
    else if (a === "buy" || a === "sell") doTrade(a, id, $("#qty").value);
    else if (a === "qbuy") doTrade("buy", id, $("#q-" + id).value);
    else if (a === "range") { S.ui.range = t.getAttribute("data-r"); save(); $$(".rng .btn").forEach(function (b) { b.classList.toggle("on", b === t); }); loadChart(byId(current.arg), S.ui.range); }
    else if (a === "dot") { var p = chartCtx.pts[+t.getAttribute("data-i")]; $("#around").innerHTML = newsAround(chartCtx.c, p.t); $("#around").scrollIntoView({ block: "nearest", behavior: "smooth" }); }
    else if (a === "pick") addFromSearch(rEl._items[+t.getAttribute("data-i")]);
    else if (a === "none") { var q = t.getAttribute("data-q"); rEl.hidden = true; qEl.value = ""; modal("<h3>Add to Watching</h3><p class='muted' style='font-size:13px'>No ticker is added. You get news only.</p><label>Company name<input name=n value='" + esc(q) + "' required maxlength=80></label><br><br><label>Note (optional)<input name=o maxlength=140></label><div class='actions'><button class='btn pri' type='submit'>Add to Watching</button><button class='btn' type='button' data-act='close'>Cancel</button></div>", function (f) { var n = f.n.value.trim(); if (n) { closeModal(); addUnlisted(n, f.o.value.trim()); } }); }
    else if (a === "reset") modal("<h3>Reset fantasy portfolio?</h3><p>This sets fantasy cash back to EUR " + num(D.start_cash, 0) + " and clears your fantasy holdings.</p><div class='actions'><button class='btn pri' type='submit'>Reset</button><button class='btn' type='button' data-act='close'>Cancel</button></div>", function () { S.cash = D.start_cash; S.hold = {}; S.log = []; save(); closeModal(); render(true); });
    else if (a === "check") runCheck();
    else if (a === "sync") { syncWatch(); toast("Sent"); }
    else if (a === "consent-accept") { S.consent = "accept"; save(); $("#consent-root").innerHTML = ""; visit(); }
    else if (a === "consent-reject") { S.consent = "reject"; save(); $("#consent-root").innerHTML = ""; }
    else if (a === "consent-reset") { S.consent = null; save(); consent(); }
  });
  document.addEventListener("change", function (e) { var t = e.target; if (t.getAttribute && t.getAttribute("data-act") === "ipo") { setOver(t.getAttribute("data-id"), { alerts: t.checked }); syncSoon(); if (t.checked && !S.token) toast("Alert saved here. Add your owner token on the Admin page so the server can run it."); } });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") { closeModal(); if (rEl) rEl.hidden = true; } if ((e.key === "Enter" || e.key === " ") && e.target.getAttribute && e.target.getAttribute("data-act") === "dot") { e.preventDefault(); e.target.dispatchEvent(new MouseEvent("click", { bubbles: true })); } });
  document.addEventListener("submit", function (e) {
    var f = e.target.closest("form[data-form]"); if (!f) return; e.preventDefault(); var k = f.getAttribute("data-form"), d = new FormData(f);
    if (k === "token") { S.token = String(d.get("t") || "").trim(); save(); toast(S.token ? "Token saved in this browser" : "Token cleared"); syncWatch(); route(); }
    else if (k === "name") { S.name = String(d.get("n") || "Player").slice(0, 24); save(); toast("Saved"); route(); }
    else if (k === "manual") { S.manual.push({ company: d.get("co"), headline: d.get("headline"), link: d.get("link"), date: new Date().toISOString() }); save(); render(true); }
    else if (k === "contact") { var to = isPh(C.contactEmail) ? "" : C.contactEmail; if (!to) return toast("The contact email is not set yet."); location.href = "mailto:" + to + "?subject=" + encodeURIComponent("Pick the Breakthrough: message from " + d.get("n")) + "&body=" + encodeURIComponent(d.get("m") + "\n\n" + d.get("e")); }
  });

  /* ---------- consent ---------- */
  function consent() {
    if (S.consent) return;
    $("#consent-root").innerHTML = '<div class="consent" role="dialog" aria-label="Visit log choice"><b>Can we log your visit?</b><p class="muted" style="margin:6px 0 0;font-size:14px">If you accept, we record the page, referrer, country, browser type and a hashed, truncated IP, and delete it after 90 days. If you reject, nothing is recorded. The game works the same either way. No cookies. <a href="#/privacy">Privacy</a></p><div class="row"><button class="btn" data-act="consent-reject">Reject</button><button class="btn" data-act="consent-accept">Accept</button></div></div>';
  }

  /* ---------- boot ---------- */
  qEl = $("#q"); rEl = $("#results");
  qEl.addEventListener("input", onQuery); qEl.addEventListener("focus", onQuery);
  $("#copy").textContent = "© " + (C.year || "2026") + " " + (C.ownerName || "");
  $("#ver").textContent = "v" + D.version + " - " + D.built;
  window.addEventListener("hashchange", route);
  consent(); inval(); route();
  // live prices: try now, then every 90 seconds while the tab is visible
  function refreshLive() { return loadQuotes().then(function () { inval(); if (["dash", "portfolio", "lb"].indexOf(current.name) >= 0 && !$("#modal-root").innerHTML) render(true); }); }
  refreshLive().then(function () { if (live.on) { visit(); if (current.name === "lb" || current.name === "dash") route(); } });
  setInterval(function () { if (!document.hidden && live.on) refreshLive(); }, 90000);
})();
