import { json, cached, fetchJson } from "../lib/common.mjs";

// GET /api/search?q=rolls   -> up to 5 listed equities from Yahoo's symbol search. Never guesses.
export default async (req) => {
  const q = (new URL(req.url).searchParams.get("q") || "").trim().slice(0, 60);
  if (q.length < 2) return json({ matches: [] });
  try {
    const d = await cached("s:" + q.toLowerCase(), 10 * 60e3, () =>
      fetchJson(`https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=10&newsCount=0&listsCount=0`));
    const matches = (d.quotes || []).filter(x => x.quoteType === "EQUITY" && x.symbol).slice(0, 5).map(x => ({
      symbol: x.symbol, name: x.longname || x.shortname || x.symbol, exchange: x.exchDisp || x.exchange || "", sector: x.sector || "" }));
    return json({ matches }, 200, 300);
  } catch (e) { return json({ matches: [], error: String(e.message || e) }); }
};
export const config = { path: "/api/search" };
