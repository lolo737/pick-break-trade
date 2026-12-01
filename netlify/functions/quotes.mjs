import { json, cached, fetchJson, fetchText, pool, stooqSymbol, parseStooqCsv } from "../lib/common.mjs";

// GET /api/quotes?symbols=NVDA,RR.L,BE   -> latest price, previous close, currency, company name
export default async (req) => {
  const syms = [...new Set((new URL(req.url).searchParams.get("symbols") || "").split(",").map(s => s.trim()).filter(Boolean))].slice(0, 100);
  if (!syms.length) return json({ error: "symbols required" }, 400);
  const yahoo = async (s) => {
    const d = await fetchJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?interval=1d&range=5d`);
    const r = d?.chart?.result?.[0]; const m = r?.meta;
    if (!m || m.regularMarketPrice == null) throw new Error("no quote");
    const closes = (r.indicators?.quote?.[0]?.close || []).filter(x => x != null);
    const prev = m.chartPreviousClose ?? (closes.length > 1 ? closes[closes.length - 2] : null);
    const price = m.regularMarketPrice;
    return { price, prev, change: prev != null ? price - prev : null, pct: prev ? ((price - prev) / prev) * 100 : null,
      currency: m.currency, name: m.longName || m.shortName || "", exchange: m.fullExchangeName || m.exchangeName || "", time: m.regularMarketTime || null, source: "yahoo" };
  };
  // Stooq is the free backup when Yahoo has nothing for a symbol
  const stooq = async (s) => { const z = stooqSymbol(s); if (!z) throw new Error("no stooq mapping"); const q = parseStooqCsv(await fetchText(`https://stooq.com/q/d/l/?s=${encodeURIComponent(z)}&i=d`)); if (!q) throw new Error("no stooq data"); return q; };
  const res = await pool(syms, 8, (s) => cached("q:" + s, 60e3, async () => { try { return await yahoo(s); } catch (e) { try { return await stooq(s); } catch { throw e; } } }));
  const quotes = {}; const errors = {};
  syms.forEach((s, i) => { if (res[i]?.error) errors[s] = res[i].error; else quotes[s] = res[i]; });
  return json({ quotes, errors, asOf: new Date().toISOString() }, 200, 60);
};
export const config = { path: "/api/quotes" };
