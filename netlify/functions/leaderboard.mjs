import { getStore } from "@netlify/blobs";
import { json } from "../lib/common.mjs";

// GET  /api/leaderboard                         -> top 50
// POST /api/leaderboard {id, name, value}       -> upsert one player. Values are self-reported: it is a fantasy game.
export default async (req) => {
  const store = getStore("ptb");
  const all = (await store.get("leaderboard", { type: "json" })) || {};
  if (req.method === "POST") {
    let b; try { b = await req.json(); } catch { return json({ error: "bad json" }, 400); }
    const id = String(b.id || ""); const name = String(b.name || "").replace(/[<>&"]/g, "").trim().slice(0, 24);
    const value = Number(b.value);
    if (!/^[a-z0-9-]{8,48}$/i.test(id) || !name || !isFinite(value) || value < 0 || value > 1e7) return json({ error: "invalid" }, 400);
    all[id] = { name, value: Math.round(value * 100) / 100, updated: new Date().toISOString() };
    const ids = Object.keys(all);
    if (ids.length > 500) ids.sort((a, b2) => all[a].updated < all[b2].updated ? -1 : 1).slice(0, ids.length - 500).forEach(k => delete all[k]);
    await store.setJSON("leaderboard", all);
  }
  const top = Object.entries(all).map(([id, v]) => ({ id: id.slice(0, 6), ...v })).sort((a, b) => b.value - a.value).slice(0, 50);
  return json({ players: top, selfReported: true });
};
export const config = { path: "/api/leaderboard" };
