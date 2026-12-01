// node tools/test_lib.mjs  (no network needed)
import assert from "node:assert/strict";
import { parseRss, isIpoHeadline, ipoQuery, googleNewsUrl, yahooSymbol } from "../netlify/lib/common.mjs";

const xml = `<rss><channel><item><title><![CDATA[Quaise Energy files for IPO &amp; more - Reuters]]></title><link>https://example.com/a?x=1&amp;y=2</link>
<pubDate>Mon, 30 Nov 2026 10:00:00 GMT</pubDate><source url="https://reuters.com">Reuters</source></item>
<item><title>Unrelated news</title><link>https://example.com/b</link></item></channel></rss>`;
const items = parseRss(xml);
assert.equal(items.length, 2);
assert.equal(items[0].title, "Quaise Energy files for IPO & more - Reuters");
assert.equal(items[0].link, "https://example.com/a?x=1&y=2");
assert.equal(items[0].source, "Reuters");
assert.equal(items[0].date, "2026-11-30T10:00:00.000Z");
assert.ok(isIpoHeadline(items[0].title, ["Quaise Energy"]));
assert.ok(!isIpoHeadline("Quaise Energy drills a hole", ["Quaise Energy"]));
assert.ok(!isIpoHeadline("Some other firm files for IPO", ["Quaise Energy"]));
assert.equal(ipoQuery("ICEYE"), '"ICEYE" (IPO OR "intention to float" OR "files for" OR prospectus OR listing)');
assert.ok(googleNewsUrl("a b").includes("q=a%20b"));
const cases = [["NVDA","NASDAQ","NVDA"],["RR","London Stock Exchange","RR.L"],["SAAB-B","Nasdaq Stockholm","SAAB-B.ST"],
  ["CLIME B","Nasdaq First North Stockholm","CLIME-B.ST"],["1211","HKEX","1211.HK"],["358","SEHK","0358.HK"],["6752","TSE","6752.T"],
  ["PLS","ASX","PLS.AX"],["NDA","XTRA","NDA.DE"],["336260","KRX","336260.KS"],["002466","SZSE","002466.SZ"],["IVPAF","OTC","IVPAF"]];
for (const [t,e,want] of cases) assert.equal(yahooSymbol(t,e), want, `${t} ${e}`);
console.log("ok: lib tests passed");

import { stooqSymbol, parseStooqCsv, parseGdelt } from "../netlify/lib/common.mjs";
import assert2 from "node:assert";
assert2.equal(stooqSymbol("NVDA"), "nvda.us"); assert2.equal(stooqSymbol("RR.L"), "rr.uk"); assert2.equal(stooqSymbol("RHM.DE"), "rhm.de"); assert2.equal(stooqSymbol("LDO.MI"), "");
const q = parseStooqCsv("Date,Open,High,Low,Close,Volume\n2026-11-28,1,2,1,100,5\n2026-12-01,1,2,1,110,5\n"); assert2.equal(q.price, 110); assert2.equal(Math.round(q.pct), 10);
assert2.equal(parseGdelt('{"articles":[{"title":"X IPO","url":"https://a.b/c","seendate":"20261201T101500Z","domain":"a.b"}]}')[0].date, "2026-12-01T10:15:00Z");
console.log("ok: fallback tests passed");
