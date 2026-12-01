// Shared helpers for the Netlify functions. No dependencies except @netlify/blobs (in the callers).

export const UA = "Mozilla/5.0 (compatible; PickTheBreakthrough/0.1; +https://github.com/lolo737/pick-break-trade)";

export function json(body, status = 200, cacheSeconds = 0) {
  const headers = { "content-type": "application/json; charset=utf-8" };
  if (cacheSeconds > 0) headers["cache-control"] = `public, max-age=${cacheSeconds}, s-maxage=${cacheSeconds}`;
  else headers["cache-control"] = "no-store";
  return new Response(JSON.stringify(body), { status, headers });
}

// tiny in-memory cache (lives as long as the function instance stays warm)
const mem = new Map();
export async function cached(key, ttlMs, fn) {
  const hit = mem.get(key);
  if (hit && hit.exp > Date.now()) return hit.val;
  const val = await fn();
  mem.set(key, { val, exp: Date.now() + ttlMs });
  if (mem.size > 500) mem.delete(mem.keys().next().value);
  return val;
}

export async function fetchText(url, ms = 9000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { headers: { "user-agent": UA, accept: "*/*" }, signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status} for ${new URL(url).host}`);
    return await r.text();
  } finally { clearTimeout(t); }
}
export async function fetchJson(url, ms) { return JSON.parse(await fetchText(url, ms)); }

export async function pool(items, limit, worker) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const n = i++; try { out[n] = await worker(items[n], n); } catch (e) { out[n] = { error: String(e.message || e) }; } }
  }));
  return out;
}

const ENT = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&apos;": "'" };
function decode(s) {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&(amp|lt|gt|quot|#39|apos);/g, m => ENT[m]).trim();
}
function tag(block, name) {
  const m = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`));
  return m ? decode(m[1]) : "";
}

// Google News RSS -> [{title, link, pubDate, source}]
export function parseRss(xml) {
  const items = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const b = m[1];
    const title = tag(b, "title");
    const link = tag(b, "link");
    if (!title || !link) continue;
    const pub = tag(b, "pubDate");
    const d = pub ? new Date(pub) : null;
    items.push({ title, link, date: d && !isNaN(d) ? d.toISOString() : null, source: tag(b, "source") });
  }
  return items;
}

export function googleNewsUrl(q) {
  return `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-IE&gl=IE&ceid=IE:en`;
}

// IPO headline filter. Deliberately strict: the company name must appear in the headline.
const IPO_WORDS = /\b(ipo|initial public offering|intention to float|itf|files? for|filed for|prospectus|listing|lists? on|to list|goes? public|going public|spac|direct listing)\b/i;
export function ipoQuery(name) {
  return `"${name}" (IPO OR "intention to float" OR "files for" OR prospectus OR listing)`;
}
export function isIpoHeadline(title, names) {
  const t = title.toLowerCase();
  return IPO_WORDS.test(title) && names.some(n => n && t.includes(n.toLowerCase()));
}

// ticker + exchange -> Yahoo symbol. The caller must still check the returned company name.
export function yahooSymbol(ticker, exchange) {
  const t = String(ticker || "").trim();
  if (!t) return "";
  const e = String(exchange || "");
  const sfx = {
    "Xetra": ".DE", "XTRA": ".DE", "Euronext Paris": ".PA", "Borsa Italiana": ".MI", "London Stock Exchange": ".L", "LSE": ".L",
    "Nasdaq Stockholm": ".ST", "Nasdaq First North Stockholm": ".ST", "KRX": ".KS", "SZSE": ".SZ", "SSE STAR": ".SS",
    "HKEX": ".HK", "SEHK": ".HK", "TSE": ".T", "ASX": ".AX",
  }[e];
  if (!sfx) return t;
  let base = t.replace(/\s+/g, "-");
  if (sfx === ".HK") base = base.padStart(4, "0");
  return base + sfx;
}

export function ownerOk(req) {
  const want = process.env.OWNER_TOKEN;
  return !!want && req.headers.get("x-owner-token") === want;
}

// ---- IPO check (used by the scheduled and the manual function) --------------------------
export async function runIpoCheck(store, { send = true } = {}) {
  const watch = (await store.get("watchlist", { type: "json" })) || [];
  const seen = (await store.get("seen", { type: "json" })) || {};
  const alerts = (await store.get("alerts", { type: "json" })) || [];
  const active = watch.filter(w => w.alerts && w.name);
  const report = { checked: active.length, newAlerts: 0, emailed: 0, errors: [] };
  const cutoff = Date.now() - 30 * 86400e3;

  for (const w of active) {
    try {
      const xml = await fetchText(googleNewsUrl(ipoQuery(w.name)));
      const names = [w.name.replace(/\s*\(.*?\)\s*/g, "").trim(), ...(w.aliases || [])];
      const fresh = parseRss(xml).filter(it => isIpoHeadline(it.title, names) && !seen[it.link] &&
        (!it.date || new Date(it.date).getTime() > cutoff)).slice(0, 5);
      if (!fresh.length) continue;
      for (const it of fresh) {
        seen[it.link] = Date.now();
        alerts.unshift({ id: w.id, company: w.name, headline: it.title, link: it.link, source: it.source, date: it.date || new Date().toISOString(), found: new Date().toISOString() });
        report.newAlerts++;
      }
      if (send && report.emailed < 10 && await sendMail(w.name, fresh)) report.emailed++;
    } catch (e) { report.errors.push(`${w.name}: ${e.message}`); }
  }
  // keep stores small
  const keys = Object.keys(seen);
  if (keys.length > 2000) keys.sort((a, b) => seen[a] - seen[b]).slice(0, keys.length - 2000).forEach(k => delete seen[k]);
  await store.setJSON("seen", seen);
  await store.setJSON("alerts", alerts.slice(0, 300));
  await store.setJSON("status", { lastRun: new Date().toISOString(), ...report });
  return report;
}

async function sendMail(company, items) {
  const key = process.env.RESEND_API_KEY, to = process.env.ALERT_EMAIL_TO;
  if (!key || !to) return false;
  const esc = s => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const lines = items.map(i => `<li><a href="${esc(i.link)}">${esc(i.title)}</a>${i.source ? " (" + esc(i.source) + ")" : ""}</li>`).join("");
  const body = {
    from: process.env.ALERT_FROM || "Pick the Breakthrough <onboarding@resend.dev>",
    to: [to],
    subject: `IPO news: ${company}`,
    html: `<p>New headline${items.length > 1 ? "s" : ""} about <b>${esc(company)}</b>:</p><ul>${lines}</ul>` +
      `<p><i>Unconfirmed - based on a news headline, not an official filing.</i></p>`,
    text: items.map(i => `${i.title}\n${i.link}`).join("\n\n") + "\n\nUnconfirmed - based on a news headline, not an official filing.",
  };
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(body),
  });
  return r.ok;
}

// ---- free fallbacks (no key) ----
// Yahoo-style symbol -> Stooq symbol. Returns "" when Stooq has no sensible mapping.
export function stooqSymbol(sym) {
  const s = String(sym || "").trim().toLowerCase(); if (!s) return "";
  const m = s.match(/^(.+)\.([a-z]{1,2})$/);
  if (!m) return s + ".us";
  const map = { de: "de", l: "uk", t: "jp", hk: "hk" };
  return map[m[2]] ? m[1] + "." + map[m[2]] : "";
}
// Daily CSV (Date,Open,High,Low,Close,Volume) -> latest price and previous close
export function parseStooqCsv(csv) {
  const rows = String(csv || "").trim().split(/\r?\n/).slice(1).map(l => l.split(",")).filter(r => r.length >= 5 && !isNaN(parseFloat(r[4])));
  if (!rows.length) return null;
  const last = rows[rows.length - 1], prev = rows.length > 1 ? parseFloat(rows[rows.length - 2][4]) : null, price = parseFloat(last[4]);
  return { price, prev, change: prev != null ? price - prev : null, pct: prev ? ((price - prev) / prev) * 100 : null, currency: "", name: "", exchange: "", time: Date.parse(last[0] + "T00:00:00Z") / 1000, source: "stooq" };
}
export function gdeltUrl(name) {
  return "https://api.gdeltproject.org/api/v2/doc/doc?mode=artlist&format=json&maxrecords=5&sort=datedesc&timespan=3months&query=" + encodeURIComponent('"' + name + '"');
}
export function parseGdelt(jsonText) {
  let d; try { d = JSON.parse(jsonText); } catch { return []; }
  return (d.articles || []).filter(a => a.title && a.url).map(a => {
    const t = String(a.seendate || ""), iso = t.length >= 15 ? `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}T${t.slice(9, 11)}:${t.slice(11, 13)}:${t.slice(13, 15)}Z` : "";
    return { title: a.title, link: a.url, date: iso, source: a.domain || "GDELT" };
  });
}
