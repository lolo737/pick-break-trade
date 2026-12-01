import { getStore } from "@netlify/blobs";
import { createHash } from "node:crypto";
import { json, ownerOk } from "../lib/common.mjs";

// POST /api/visit {page, ref}   only called by the site AFTER the visitor pressed Accept.
// Stores: time, page, referrer host, country, browser family, and a truncated hash of the IP (never the IP). Deleted after 90 days.
// GET  /api/visits (header x-owner-token) -> the log, for the Admin page.
const DAY = 86400e3;
function browser(ua = "") {
  if (/Edg\//.test(ua)) return "Edge"; if (/OPR\/|Opera/.test(ua)) return "Opera"; if (/Firefox\//.test(ua)) return "Firefox";
  if (/Chrome\//.test(ua)) return "Chrome"; if (/Safari\//.test(ua)) return "Safari"; return "Other";
}
export default async (req, context) => {
  const store = getStore("ptb");
  if (req.method === "GET") {
    if (!ownerOk(req)) return json({ error: "unauthorised" }, 401);
    return json({ visits: (await store.get("visits", { type: "json" })) || [] });
  }
  if (req.method !== "POST") return json({ error: "method" }, 405);
  let b = {}; try { b = await req.json(); } catch {}
  const ip = context?.ip || req.headers.get("x-nf-client-connection-ip") || "";
  const hash = createHash("sha256").update(ip + (process.env.OWNER_TOKEN || "salt")).digest("hex").slice(0, 10);
  let ref = ""; try { ref = b.ref ? new URL(String(b.ref)).host : ""; } catch {}
  const entry = { t: new Date().toISOString(), page: String(b.page || "/").slice(0, 80), ref: ref.slice(0, 80),
    country: context?.geo?.country?.code || "", browser: browser(req.headers.get("user-agent") || ""), ip: hash };
  const now = Date.now();
  const list = ((await store.get("visits", { type: "json" })) || []).filter(v => now - new Date(v.t).getTime() < 90 * DAY);
  list.unshift(entry);
  await store.setJSON("visits", list.slice(0, 3000));
  return json({ ok: true });
};
export const config = { path: ["/api/visit", "/api/visits"] };
