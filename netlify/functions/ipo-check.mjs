import { getStore } from "@netlify/blobs";
import { json, ownerOk, runIpoCheck } from "../lib/common.mjs";

// POST /api/ipo-check (header x-owner-token): run the IPO headline check now ("Check now" button).
export default async (req) => {
  if (!ownerOk(req)) return json({ error: "unauthorised" }, 401);
  return json(await runIpoCheck(getStore("ptb")));
};
export const config = { path: "/api/ipo-check" };
