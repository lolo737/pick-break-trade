import { getStore } from "@netlify/blobs";
import { runIpoCheck } from "../lib/common.mjs";

// Runs once a day at 07:00 UTC. Netlify scheduled function.
export default async () => { await runIpoCheck(getStore("ptb")); };
export const config = { schedule: "0 7 * * *" };
