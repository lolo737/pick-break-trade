import { getStore } from "@netlify/blobs";
import { json, ownerOk } from "../lib/common.mjs";

// POST /api/watchlist  (header x-owner-token)  body: [{id,name,aliases,alerts}]
// The browser syncs the Watching list here so the daily job knows which companies to check.
export default async (req) => {
  if (!ownerOk(req)) return json({ error: "unauthorised" }, 401);
  const store = getStore("ptb");
  if (req.method === "GET") return json((await store.get("watchlist", { type: "json" })) || []);
  if (req.method !== "POST") return json({ error: "method" }, 405);
  let body; try { body = await req.json(); } catch { return json({ error: "bad json" }, 400); }
  if (!Array.isArray(body) || body.length > 200) return json({ error: "expected an array of up to 200" }, 400);
  const clean = body.map(w => ({
    id: String(w.id || "").slice(0, 60), name: String(w.name || "").slice(0, 120),
    aliases: (Array.isArray(w.aliases) ? w.aliases : []).slice(0, 8).map(a => String(a).slice(0, 80)), alerts: !!w.alerts,
  })).filter(w => w.id && w.name);
  await store.setJSON("watchlist", clean);
  return json({ saved: clean.length, alertsOn: clean.filter(w => w.alerts).length });
};
export const config = { path: "/api/watchlist" };
