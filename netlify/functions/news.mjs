import { json, cached, fetchText, parseRss, googleNewsUrl, pool } from "../lib/common.mjs";

// GET /api/news?names=Rolls-Royce|Bloom Energy|Quaise Energy   -> latest headlines per name (Google News RSS)
export default async (req) => {
  const names = [...new Set((new URL(req.url).searchParams.get("names") || "").split("|").map(s => s.trim()).filter(Boolean))].slice(0, 30);
  if (!names.length) return json({ error: "names required" }, 400);
  const res = await pool(names, 6, (n) => cached("n:" + n, 15 * 60e3, async () => {
    const q = `"${n.replace(/\s*\(.*?\)\s*/g, "").trim()}"`;
    return parseRss(await fetchText(googleNewsUrl(q))).slice(0, 4);
  }));
  const news = {}; names.forEach((n, i) => { news[n] = Array.isArray(res[i]) ? res[i] : []; });
  return json({ news, asOf: new Date().toISOString() }, 200, 900);
};
export const config = { path: "/api/news" };
