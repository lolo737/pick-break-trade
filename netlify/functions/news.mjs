import { json, cached, fetchText, parseRss, googleNewsUrl, gdeltUrl, parseGdelt, pool } from "../lib/common.mjs";

// GET /api/news?names=Rolls-Royce|Bloom Energy|Quaise Energy   -> latest headlines per name (Google News RSS)
export default async (req) => {
  const names = [...new Set((new URL(req.url).searchParams.get("names") || "").split("|").map(s => s.trim()).filter(Boolean))].slice(0, 30);
  if (!names.length) return json({ error: "names required" }, 400);
  const res = await pool(names, 6, (n) => cached("n:" + n, 15 * 60e3, async () => {
    const q = `"${n.replace(/\s*\(.*?\)\s*/g, "").trim()}"`;
    return parseRss(await fetchText(googleNewsUrl(q))).slice(0, 4);
  }));
  const news = {}; names.forEach((n, i) => { news[n] = Array.isArray(res[i]) ? res[i] : []; });
  // GDELT backup for names Google found nothing for. GDELT allows about one request per 5 seconds, so only a few, one at a time.
  const empty = names.filter(n => !news[n].length).slice(0, 3);
  for (const n of empty) {
    try { news[n] = await cached("g:" + n, 60 * 60e3, async () => parseGdelt(await fetchText(gdeltUrl(n.replace(/\s*\(.*?\)\s*/g, "").trim()), 8000)).slice(0, 4)); } catch {}
    await new Promise(r => setTimeout(r, 5200));
  }
  return json({ news, asOf: new Date().toISOString() }, 200, 900);
};
export const config = { path: "/api/news" };
