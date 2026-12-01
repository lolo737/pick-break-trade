import { getStore } from "@netlify/blobs";
import { json } from "../lib/common.mjs";

// GET /api/alerts -> saved IPO alerts + last job status. Headlines only, nothing private.
export default async () => {
  const store = getStore("ptb");
  return json({ alerts: (await store.get("alerts", { type: "json" })) || [], status: (await store.get("status", { type: "json" })) || null });
};
export const config = { path: "/api/alerts" };
