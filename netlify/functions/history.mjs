import { json, cached, fetchJson } from "../lib/common.mjs";

// GET /api/history?symbol=NVDA&range=1d|1mo|1y
const MAP = { "1d": ["1d", "5m"], "1mo": ["1mo", "1d"], "1y": ["1y", "1d"] };
export default async (req) => {
  const u = new URL(req.url);
  const symbol = (u.searchParams.get("symbol") || "").trim();
  const range = u.searchParams.get("range") || "1mo";
  if (!symbol || !MAP[range]) return json({ error: "symbol and range (1d, 1mo, 1y) required" }, 400);
  try {
    const out = await cached(`h:${symbol}:${range}`, 15 * 60e3, async () => {
      const [r, i] = MAP[range];
      const d = await fetchJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${i}&range=${r}`);
      const x = d?.chart?.result?.[0];
      const ts = x?.timestamp || []; const cl = x?.indicators?.quote?.[0]?.close || [];
      const points = [];
      ts.forEach((t, k) => { if (cl[k] != null) points.push({ t: t * 1000, p: cl[k] }); });
      return { symbol, range, currency: x?.meta?.currency || "", points };
    });
    if (!out.points.length) return json({ symbol, range, points: [], note: "No history available" }, 200, 300);
    return json(out, 200, 900);
  } catch (e) { return json({ symbol, range, points: [], error: String(e.message || e) }, 200); }
};
export const config = { path: "/api/history" };
