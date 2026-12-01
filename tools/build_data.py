#!/usr/bin/env python3
"""Builds data/data.js from the watchlist CSV + workbook and the original dashboard seed.

Run from the repo root:  python3 tools/build_data.py
Needs: openpyxl (pip install openpyxl)

Prices are DEMO DATA: the original 19 use the fixed demo prices from the first build,
the rest are made up from a seeded generator so the page is stable. None are real quotes.
"""
import csv, hashlib, json, math, re, datetime, random
import openpyxl

CSV = "tools/energy_watchlist.csv"
XLSX = "tools/energy_watchlist.xlsx"

# ---- original dashboard (fixed demo data) -------------------------------------------
# ticker, group, name, exchange, price, change, pct
ORIGINAL = [
    ("ACHR", "Air mobility", "Archer Aviation Inc.", "NYSE", 3.33, 0.11, 3.42),
    ("AIR", "Aerospace", "Airbus SE", "Euronext Paris", 193.54, -0.29, -0.15),
    ("AMD", "Chips", "Advanced Micro Devices, Inc.", "NASDAQ", 427.78, 3.25, 0.76),
    ("ASML", "Chips", "ASML Holding N.V.", "NASDAQ", 1316.13, -9.61, -0.73),
    ("AVIO", "Space", "Avio", "Borsa Italiana", 13.40, 0.32, 2.37),
    ("BA", "Defence", "BAE Systems plc", "London Stock Exchange", 1925.00, 29.45, 1.53),
    ("HO", "Defence", "Thales S.A.", "Euronext Paris", 237.90, 4.16, 1.75),
    ("JOBY", "Air mobility", "Joby Aviation, Inc.", "NYSE", 4.02, -0.03, -0.74),
    ("LDO", "Defence", "Leonardo S.p.A.", "Borsa Italiana", 52.19, 1.57, 3.00),
    ("LMT", "Defence", "Lockheed Martin", "NYSE", 468.20, -3.46, -0.74),
    ("NVDA", "Chips", "NVIDIA Corporation", "NASDAQ", 152.55, 2.09, 1.37),
    ("ORA", "Geothermal", "Ormat Technologies, Inc.", "NYSE", 85.53, 0.53, 0.62),
    ("RHM", "Defence", "Rheinmetall", "Xetra", 612.50, 11.15, 1.82),
    ("RKLB", "Space", "Rocket Lab Corporation", "NASDAQ", 54.27, 3.61, 6.66),
    ("RR", "Aerospace", "Rolls-Royce Holdings plc", "London Stock Exchange", 1320.40, 26.54, 2.01),
    ("SAAB-B", "Defence", "Saab AB (publ)", "Nasdaq Stockholm", 640.20, 16.52, 2.58),
    ("SAF", "Aerospace", "Safran SA", "Euronext Paris", 304.20, 5.08, 1.67),
    ("SMCI", "Chips", "Super Micro Computer, Inc.", "NASDAQ", 23.78, 0.02, 0.08),
]
# Bloom Energy was in the original board too
ORIGINAL.append(("BE", "Energy tech", "Bloom Energy", "NYSE", 24.85, 1.02, 4.11))
NEEDS_CHECK_ORIGINAL = {"LDO"}

ORIGINAL_WATCHING = [
    ("Bialetti Industrie", "Consumer", "Delisted in 2025. Kept for news only.", []),
    ("Bosch SOFC (the mystery box)", "Energy tech",
     "Bosch solid oxide fuel cell cabinet (10 kW class) that can run on natural gas, biogas or hydrogen. "
     "Seen at the Berlin Energy Transition Dialogue, March 2022. Bosch exited the SOFC market in 2025. Kept for news only.",
     ["Bosch", "Bosch SOFC", "mystery box", "Robert Bosch GmbH"]),
    ("Doroni Aerospace", "Air mobility", "", []),
    ("Heart Aerospace", "Aerospace", "Hybrid-electric regional aircraft. Not publicly listed.", []),
    ("ICEYE", "Space", "", []),
    ("Quaise Energy", "Energy tech",
     "Millimetre-wave geothermal drilling. Not publicly listed. Project Obsidian, Oregon.", ["Quaise"]),
    ("Rictor", "Air mobility", "", []),
]
ORIGINAL_SECTOR_FOR_WATCH = {"Quaise Energy": "Geothermal", "Bosch SOFC (the mystery box)": "Fuel cells"}

# ---- helpers -------------------------------------------------------------------------
CCY = {
    "NYSE": "USD", "NASDAQ": "USD", "Nasdaq": "USD", "NYSE American": "USD", "US OTC": "USD", "OTC": "USD",
    "Xetra": "EUR", "XTRA": "EUR", "Euronext Paris": "EUR", "Borsa Italiana": "EUR",
    "London Stock Exchange": "GBX", "LSE": "GBX",
    "Nasdaq Stockholm": "SEK", "Nasdaq First North Stockholm": "SEK",
    "KRX": "KRW", "SZSE": "CNY", "SSE STAR": "CNY", "HKEX": "HKD", "SEHK": "HKD", "TSE": "JPY", "ASX": "AUD",
}
RANGE = {"USD": (4, 320), "EUR": (5, 220), "GBX": (150, 3200), "SEK": (40, 900), "KRW": (20000, 600000),
         "CNY": (8, 320), "HKD": (4, 160), "JPY": (900, 9000), "AUD": (2, 40)}


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def seeded(key):
    return random.Random(int(hashlib.sha256(key.encode()).hexdigest()[:12], 16))


def demo_price(key, ccy):
    r = seeded("price:" + key)
    lo, hi = RANGE.get(ccy, (5, 200))
    price = math.exp(r.uniform(math.log(lo), math.log(hi)))
    pct = round(r.uniform(-3.2, 4.4), 2)
    price = round(price, 2) if price < 1000 else round(price, 0)
    chg = round(price * pct / 100, 2)
    return price, chg, pct


def group_slug(g):
    return slug(g)


# ---- read watchlist ------------------------------------------------------------------
verified = {}
status = {}
pickable = {}
for r in csv.DictReader(open(CSV, encoding="utf-8-sig")):
    if not r["Company"]:
        continue
    verified[r["Company"]] = r["Ticker_verified"]
    status[r["Company"]] = r["Status"]
    pickable[r["Company"]] = r["Pickable"] == "yes"

wb = openpyxl.load_workbook(XLSX)
ws = wb["Watchlist"]
rows = [r for r in ws.iter_rows(min_row=2, values_only=True) if r[0]]

IPO_ON = {"Radiant Industries", "Oxford PV", "Swift Solar", "Copenhagen Atomics",
          "Clean Core Thorium Energy", "Peak Energy", "HiNa Battery", "X-Energy", "Ronbay Technology"}
HINT_TICKER = {}
for r in csv.DictReader(open(CSV, encoding="utf-8-sig")):
    if r["Company"]:
        HINT_TICKER[r["Company"]] = (r["Exchange"], r["Ticker"])

companies = []
seen_ids = set()


def add(c):
    base = c["id"]
    i = 2
    while c["id"] in seen_ids:
        c["id"] = f"{base}-{i}"
        i += 1
    seen_ids.add(c["id"])
    companies.append(c)


by_name = {}
for r in rows:
    (name, listing, country, what, why, st, notes, cat, sector) = r[:9]
    by_name[name] = dict(listing=listing, country=country, what=what or "", st=st, cat=cat, sector=sector)

# 1) original listed
for t, grp, name, exch, price, chg, pct in ORIGINAL:
    ccy = CCY[exch]
    extra = by_name.get("Bloom Energy") if t == "BE" else None
    add(dict(id=slug(name), name=name, ticker=t, exchange=exch, ccy=ccy, country=(extra or {}).get("country", ""),
             group=grp, cat=("Fuel cells" if t == "BE" else grp), sector=("Fuel cells" if t == "BE" else grp),
             list="standby", status="listed", needsCheck=t in NEEDS_CHECK_ORIGINAL,
             blurb=(extra or {}).get("what", ""), note="", alerts=False, ipo="None",
             price=price, change=chg, pct=pct, aliases=[]))

# 2) original watching
for name, grp, note, aliases in ORIGINAL_WATCHING:
    add(dict(id=slug(name.split(" (")[0]), name=name, ticker="", exchange="", ccy="", country="",
             group=grp, cat=ORIGINAL_SECTOR_FOR_WATCH.get(name, grp), sector=ORIGINAL_SECTOR_FOR_WATCH.get(name, grp),
             list="watching", status="private", needsCheck=False, blurb="", note=note, alerts=False,
             ipo="None", aliases=aliases))

# 3) CSV / workbook seed (skip anything already on the board)
have = {c["name"].lower() for c in companies} | {"bloom energy"}
for r in rows:
    (name, listing, country, what, why, st, notes, cat, sector) = r[:9]
    if name.lower() in have:
        continue
    exch_hint, tick_hint = HINT_TICKER.get(name, ("", ""))
    exch, tick = exch_hint, tick_hint
    if listing and ": " in listing:
        exch, tick = listing.split(": ", 1)
        if exch.startswith(("Private", "State")):
            exch, tick = "", ""
        exch = re.sub(r"\s*\(.*?\)", "", exch).replace(" Market", "").strip()
        tick = re.sub(r"\s*\(.*?\)", "", tick).strip()
    tick = "" if tick in ("no ticker",) else tick
    ccy = CCY.get(exch, "") if exch else ""
    is_pick = pickable.get(name, False)
    needs = verified.get(name) == "check"
    entry = dict(id=slug(name.split(" (")[0]), name=name, ticker=tick if tick else "", exchange=exch, ccy=ccy,
                 country=country or "", group=cat, cat=sector, sector=sector, blurb=what or "", note="",
                 alerts=name in IPO_ON, ipo="None", aliases=[], needsCheck=needs)
    if name.startswith("Dürr"):
        entry["aliases"] = ["Duerr", "Cyplan ORC"]
    if is_pick and ccy:
        price, chg, pct = demo_price(name, ccy)
        entry.update(list="standby", status="listed", price=price, change=chg, pct=pct)
    else:
        label = {"Ruled out": "ruled-out", "Check listing": "unconfirmed"}.get(st, "private")
        entry.update(list="watching", status=label)
        if label == "unconfirmed" and tick:
            entry["hint"] = f"{exch + ' ' if exch else ''}{tick}".strip()
        if label == "ruled-out":
            entry["note"] = "Ruled out. Kept for news only, never tradable."
        if label == "unconfirmed":
            entry["note"] = "Listing not confirmed. Not tradable until a symbol check finds an exact match."
    if name == "Bosch (Robert Bosch GmbH)":
        continue  # covered by the Bosch SOFC card
    add(entry)

# ---- FX (demo) -------------------------------------------------------------------------
FX = {"EUR": 1.0, "USD": 0.92, "GBX": 0.0117, "SEK": 0.087, "KRW": 0.00067, "CNY": 0.128,
      "HKD": 0.118, "JPY": 0.0061, "AUD": 0.60}

# ---- news ------------------------------------------------------------------------------
NEWS = [
    dict(id="quaise-google", headline="Quaise signs deal to sell 50 MW of superhot rock geothermal power to Google",
         summary="Texas-based Quaise Energy has agreed what is described as the first commercial-scale superhot rock geothermal deal, "
                 "selling 50 megawatts from its Newberry Volcano site in Oregon to Google. The power is meant for three Google data centres "
                 "in The Dalles, as early as 2030. The plant is still being built, so this is a plan, not running capacity.",
         source="OPB", date="2026-11-17", url="https://www.opb.org/article/2026/11/17/google-oregon-bend-la-pine-superhot-rocks-technology-energy-power/",
         tags=["quaise-energy"], score=90, demo=False),
    dict(id="quaise-seriesb", headline="Quaise Energy raises $134 million to drill superhot rock",
         summary="Geothermal developer Quaise raised $134 million in a Series B round led by Prelude Ventures. The money goes toward a 250-megawatt "
                 "plant being built south of Oregon's Newberry Volcano. The chief executive said a large technology customer had already signed "
                 "for the first 50 megawatts but declined to name it.",
         source="Bloomberg Law", date="2026-07-07", url="https://news.bloomberglaw.com/private-equity/geothermal-startup-raises-144-million-to-drill-superhot-rocks",
         tags=["quaise-energy"], score=85, demo=False),
    dict(id="bosch-sofc-exit", headline="Bosch stops industrialising solid oxide fuel cells",
         summary="Bosch said it will discontinue work on industrialising decentralised power systems based on solid oxide fuel cells, about 550 jobs "
                 "in that business. It said the market had not developed as expected and that it will focus on hydrogen electrolysers. "
                 "The decision also ended its partnership with Ceres Power and put its stake in Ceres up for sale.",
         source="eeNews Europe", date="2025-02-20", url="https://www.eenewseurope.com/en/bosch-cuts-solid-oxide-fuel-cell-business/",
         tags=["bosch-sofc", "ceres-power", "bloom-energy"], score=88, demo=False),
    dict(id="demo-avio", headline="Avio lifts solid rocket motor output as European launch demand climbs",
         summary="Demo headline. This article is placeholder text for the news layout and is not real news. It shows how a three line summary "
                 "is cut off with an ellipsis when it is longer than the card allows, and how a shorter one keeps its natural height without padding.",
         source="Space Intel", daysAgo=3, url="", tags=["avio"], score=92, demo=True),
    dict(id="demo-bloom", headline="Bloom Energy signs fuel-cell deal with data centre operator",
         summary="Demo headline. Placeholder text for the news layout, not real news. Used to test how company tags and the source row line up "
                 "under the summary on the Dashboard, the Stock page and the Alerts page.",
         source="Energy Ledger", daysAgo=9, url="", tags=["bloom-energy"], score=81, demo=True),
    dict(id="demo-lmt", headline="Lockheed Martin trims delivery outlook on F-35 supply chain snag",
         summary="Demo headline. Placeholder text for the news layout, not real news.",
         source="Market Desk", daysAgo=16, url="", tags=["lockheed-martin"], score=74, demo=True),
    dict(id="demo-rhm", headline="Rheinmetall wins framework order for 155mm ammunition lines",
         summary="Demo headline. Placeholder text for the news layout, not real news. A longer line is used here so you can see the clamp at "
                 "work: the summary stops after three lines and ends with an ellipsis, so every card in the list scans the same way.",
         source="Defence Wire", daysAgo=23, url="", tags=["rheinmetall"], score=88, demo=True),
    dict(id="demo-heart", headline="Heart Aerospace pushes hybrid-electric regional flight tests to 2027",
         summary="Demo headline. Placeholder text for the news layout, not real news.",
         source="Aero Brief", daysAgo=28, url="", tags=["heart-aerospace"], score=58, demo=True),
]

PLAYERS = [("Paper Tiger", 11840), ("Demo Player 2", 10920), ("Demo Player 3", 10410), ("Demo Player 4", 9870), ("Demo Player 5", 9350)]

out = dict(
    version="0.1.0",
    built=datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
    start_cash=10000, fx=FX, companies=companies, news=NEWS, players=PLAYERS,
)
open("data/data.js", "w", encoding="utf-8").write("window.PTB_DATA = " + json.dumps(out, ensure_ascii=False, indent=1) + ";\n")
print(len(companies), "companies:", sum(c["list"] == "standby" for c in companies), "standby,",
      sum(c["list"] == "watching" for c in companies), "watching")
