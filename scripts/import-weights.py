#!/usr/bin/env python3
"""Import past bodyweights into weight_logs from a TSV (Edwin, 1 Dec 2026).

Columns (header row required): date, time, kg, source
  date   YYYY-MM-DD
  time   HH:MM, or empty when unknown
  kg     number, one decimal kept (comma or point)
  source free text, e.g. scale-photo

    python3 import-weights.py weights.tsv            # dry run: shows what would be added
    python3 import-weights.py weights.tsv --apply    # writes

No duplicates: a row whose date + time is already in weight_logs is skipped (the database also
refuses it once supabase/sessions-and-weight-2026-12-01.sql has run). Another kg for the same
moment, or the same kg on that day with one time missing, is printed and not written. Needs that SQL first for
--apply (the time and source columns). Same credentials file as query-logs.py; the user id
comes from "user_id" in it, or from his existing weight or workout rows when only one person
has rows.
"""
import csv
import datetime
import json
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

CONFIG_PATH = Path.home() / ".saulog-os-service.json"


def parse(path):
    rows, bad = [], []
    with open(path, newline="") as f:
        for i, r in enumerate(csv.DictReader(f, delimiter="\t"), start=2):
            d = (r.get("date") or "").strip()
            t = (r.get("time") or "").strip()[:5]
            k = (r.get("kg") or "").strip().replace(",", ".")
            try:
                kg = round(float(k), 1)
            except ValueError:
                kg = None
            try:
                datetime.date.fromisoformat(d)
                ok_date = bool(re.fullmatch(r"\d{4}-\d{2}-\d{2}", d))
            except ValueError:
                ok_date = False
            if not ok_date or (t and not re.fullmatch(r"\d{2}:\d{2}", t)) or kg is None or not 30 <= kg <= 300:
                bad.append((i, r))
                continue
            rows.append({"date": d, "time": t, "kg": kg, "source": (r.get("source") or "import").strip() or "import"})
    return rows, bad


def call(cfg, method, path, body=None):
    req = urllib.request.Request(f"{cfg['supabase_url'].rstrip('/')}/rest/v1/{path}", method=method,
                                 data=json.dumps(body).encode() if body is not None else None)
    req.add_header("apikey", cfg["service_role_key"])
    req.add_header("Authorization", f"Bearer {cfg['service_role_key']}")
    req.add_header("Content-Type", "application/json")
    if method == "POST":
        req.add_header("Prefer", "resolution=ignore-duplicates,return=minimal")
    with urllib.request.urlopen(req, timeout=15) as resp:
        raw = resp.read()
        return json.loads(raw) if raw else None


def user_id(cfg):
    if cfg.get("user_id"):
        return cfg["user_id"]
    ids = set()
    for t in ("weight_logs", "workout_logs"):
        ids |= {r["user_id"] for r in call(cfg, "GET", f"{t}?select=user_id&order=date.desc&limit=500")}
    if len(ids) != 1:
        sys.exit(f"Found {len(ids)} user ids in the logs; put \"user_id\" in {CONFIG_PATH}.")
    return ids.pop()


def plan(rows, have):
    """Rows to add, and what to say about the others."""
    days = {}  # date -> {time: kg}
    for r in have:
        days.setdefault(r["date"], {})[(r.get("time") or "")[:5]] = float(r["kg"])
    new, notes = [], []
    for r in rows:
        d, t, kg = r["date"], r["time"], r["kg"]
        day = days.setdefault(d, {})
        if t in day:
            if day[t] != kg:
                notes.append(f"NOT changed: {d} {t or '--:--'} is {day[t]} kg, the file says {kg} kg. Correct it by hand if the file is right.")
        elif kg in (day.values() if not t else [day.get("")]):
            notes.append(f"NOT added: {d} {t or '--:--'} {kg} kg looks like the {kg} kg already there that day, one of the two has no time.")
        else:
            day[t] = kg
            new.append(r)
    return new, notes


def main():
    args = sys.argv[1:]
    if not args or args[0].startswith("-"):
        sys.exit(__doc__)
    rows, bad = parse(args[0])
    for line, r in bad:
        print(f"skipped line {line}, not a valid date/time/kg: {dict(r)}")
    cfg = json.loads(CONFIG_PATH.read_text())
    uid = user_id(cfg)
    have = []
    while True:  # Supabase gives at most 1,000 rows per request
        page = call(cfg, "GET", f"weight_logs?select=*&user_id=eq.{uid}&order=date,id&limit=1000&offset={len(have)}")
        have += page
        if len(page) < 1000:
            break
    has_time = bool(have) and "time" in have[0]
    new, notes = plan(rows, have)
    print(f"{len(rows)} valid rows, {len(rows) - len(new)} not added (already there), {len(new)} to add, {len(bad)} skipped")
    for r in new:
        print(f"  {r['date']} {r['time'] or '--:--'}  {r['kg']} kg  ({r['source']})")
    for n in notes:
        print(n)
    if "--apply" not in args:
        print("Dry run. Add --apply to write.")
        return
    if have and not has_time:
        sys.exit("weight_logs has no time column yet: run supabase/sessions-and-weight-2026-12-01.sql first.")
    if new:
        call(cfg, "POST", "weight_logs?on_conflict=user_id,date,time", [{**r, "user_id": uid} for r in new])
    print(f"Added {len(new)}.")


if __name__ == "__main__":
    try:
        main()
    except urllib.error.HTTPError as e:
        sys.exit(f"Supabase said {e.code}: {e.read().decode(errors='replace')[:300]}")
