#!/usr/bin/env python3
"""Apply a Quarters cleanup (fix.json) to the Supabase quarters_logs table. Dry run unless --apply.

    python3 quarters-fix.py fix.json              print every change, write nothing
    python3 quarters-fix.py fix.json --apply      write the batch, then print what changed
    python3 quarters-fix.py --self-test           the op planner on a synthetic table, no network

fix.json, the same four ops the quarters skill has always used:
    {"merge":   {"old label": "Canonical Label"},
     "fill":    [{"date": "2026-09-12", "from": "00:00", "to": "04:00", "label": "Sleep", "force": false}],
     "cat":     {"label": "health"},
     "confirm": ["label"]}

Rules built in, from the quarters skill: never a row for a future slot; fill never overwrites an
existing row unless force is true; category values are the app's own set; labels are written verbatim.
Credentials come from ~/.saulog-os-service.json, which Edwin creates himself (see HANDOFF.md). The
script never prints the key and never creates the file.

Built 18 Sep 2026 when Quarters moved fully into Saulog OS (ruling C9). Read side: query-logs.py.
"""
import json
import sys
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta
from pathlib import Path

CONFIG_PATH = Path.home() / ".saulog-os-service.json"
TABLE = "quarters_logs"
CATEGORIES = {"admin", "build", "consume", "study", "people", "sleep", "health", "unsorted"}


def load_config():
    if not CONFIG_PATH.exists():
        sys.exit(f"No config at {CONFIG_PATH}. Edwin creates it himself; this script never will.")
    cfg = json.loads(CONFIG_PATH.read_text())
    missing = [k for k in ("supabase_url", "service_role_key") if not cfg.get(k)]
    if missing:
        sys.exit(f"{CONFIG_PATH} is missing: {', '.join(missing)}")
    return cfg


def _req(cfg, method, path, body=None, prefer=None):
    req = urllib.request.Request(f"{cfg['supabase_url'].rstrip('/')}/rest/v1/{path}", method=method)
    req.add_header("apikey", cfg["service_role_key"])
    req.add_header("Authorization", f"Bearer {cfg['service_role_key']}")
    req.add_header("Content-Type", "application/json")
    if prefer:
        req.add_header("Prefer", prefer)
    data = json.dumps(body).encode() if body is not None else None
    try:
        with urllib.request.urlopen(req, data=data, timeout=15) as resp:
            raw = resp.read()
            return json.loads(raw) if raw else []
    except urllib.error.HTTPError as e:
        sys.exit(f"{method} {path} failed: {e.code} {e.read().decode(errors='replace')}")
    except urllib.error.URLError as e:
        sys.exit(f"{method} {path} failed (network): {e.reason}")


def fetch_all(cfg, since, until):
    return _req(cfg, "GET", f"{TABLE}?date=gte.{since}&date=lte.{until}&order=date.asc,time.asc")


def slots(start, end):
    h, m = map(int, start.split(":"))
    eh, em = map(int, end.split(":"))
    t = h * 60 + m
    stop = eh * 60 + em
    out = []
    while t < stop:
        out.append(f"{t // 60:02d}:{t % 60:02d}")
        t += 15
    return out


def plan(rows, fix, now=None):
    """Turn a fix.json into a list of (kind, payload) changes against the given rows. Pure, testable."""
    now = now or datetime.now()
    by_key = {(r["date"], r["time"]): r for r in rows}
    changes = []
    user_id = rows[0]["user_id"] if rows else None
    for old, new in (fix.get("merge") or {}).items():
        for r in rows:
            if r["label"] == old:
                changes.append(("update", {"id": r["id"], "label": new}, f"{r['date']} {r['time']}: {old!r} -> {new!r}"))
    for f in fix.get("fill") or []:
        for t in slots(f["from"], f["to"]):
            when = datetime.strptime(f"{f['date']} {t}", "%Y-%m-%d %H:%M")
            if when > now:
                changes.append(("skip", None, f"{f['date']} {t}: in the future, never filled"))
                continue
            existing = by_key.get((f["date"], t))
            if existing and not f.get("force"):
                changes.append(("skip", None, f"{f['date']} {t}: already {existing['label']!r}, force not set"))
                continue
            if existing:
                changes.append(("update", {"id": existing["id"], "label": f["label"]}, f"{f['date']} {t}: forced {existing['label']!r} -> {f['label']!r}"))
            else:
                row = {"date": f["date"], "time": t, "label": f["label"], "category": "unsorted", "confirmed": False}
                if user_id:
                    row["user_id"] = user_id
                changes.append(("insert", row, f"{f['date']} {t}: new {f['label']!r}"))
    for label, cat in (fix.get("cat") or {}).items():
        if cat not in CATEGORIES:
            sys.exit(f"unknown category {cat!r}; the app knows {sorted(CATEGORIES)}")
        for r in rows:
            if r["label"] == label and (r["category"] != cat or not r["confirmed"]):
                changes.append(("update", {"id": r["id"], "category": cat, "confirmed": True}, f"{r['date']} {r['time']}: {label!r} category {r['category']} -> {cat}, confirmed"))
    for label in fix.get("confirm") or []:
        for r in rows:
            if r["label"] == label and not r["confirmed"]:
                changes.append(("update", {"id": r["id"], "confirmed": True}, f"{r['date']} {r['time']}: {label!r} confirmed as {r['category']}"))
    return changes


def apply(cfg, changes):
    inserts = [p for k, p, _ in changes if k == "insert"]
    updates = [p for k, p, _ in changes if k == "update"]
    if inserts:
        _req(cfg, "POST", TABLE, inserts, prefer="return=minimal")
    for u in updates:
        rid = u.pop("id")
        _req(cfg, "PATCH", f"{TABLE}?id=eq.{rid}", u, prefer="return=minimal")
    return len(inserts), len(updates)


def self_test():
    rows = [
        {"id": "a", "user_id": "u", "date": "2026-09-10", "time": "08:00", "label": "walk 2km", "category": "unsorted", "confirmed": False},
        {"id": "b", "user_id": "u", "date": "2026-09-10", "time": "08:15", "label": "Walk", "category": "health", "confirmed": False},
    ]
    fix = {"merge": {"walk 2km": "Walk"}, "fill": [{"date": "2026-09-10", "from": "08:00", "to": "08:45", "label": "Sleep"},
           {"date": "2099-01-01", "from": "00:00", "to": "00:15", "label": "Sleep"}], "cat": {"Walk": "health"}, "confirm": ["Walk"]}
    ch = plan(rows, fix, now=datetime(2026, 9, 18, 12, 0))
    kinds = [k for k, _, _ in ch]
    checks = [
        ("merge relabels one row", kinds.count("update") >= 1 and any(p and p.get("label") == "Walk" for k, p, _ in ch if k == "update")),
        ("fill inserts only the empty slot", sum(1 for k, p, _ in ch if k == "insert") == 1),
        ("fill skips the two taken slots without force", sum(1 for k, _, m in ch if k == "skip" and "force not set" in m) == 2),
        ("future slot never filled", any("in the future" in m for k, _, m in ch if k == "skip")),
        ("cat confirms and sets health", any(p and p.get("category") == "health" for k, p, _ in ch if k == "update")),
        ("slots helper counts 15 minute steps", slots("08:00", "09:00") == ["08:00", "08:15", "08:30", "08:45"]),
    ]
    bad = 0
    for name, ok in checks:
        print(f"  [{'ok ' if ok else 'BAD'}] {name}")
        bad += not ok
    return 1 if bad else 0


def main(argv):
    if "--self-test" in argv:
        return self_test()
    args = [a for a in argv if not a.startswith("--")]
    if not args:
        print(__doc__)
        return 2
    fix = json.loads(Path(args[0]).read_text())
    dates = set()
    for f in fix.get("fill") or []:
        dates.add(f["date"])
    since = min(dates) if dates else (date.today() - timedelta(days=60)).isoformat()
    until = max(dates) if dates else date.today().isoformat()
    if fix.get("merge") or fix.get("cat") or fix.get("confirm"):
        since = min(since, (date.today() - timedelta(days=60)).isoformat())
        until = max(until, date.today().isoformat())
    cfg = load_config()
    rows = fetch_all(cfg, since, until)
    changes = plan(rows, fix)
    for kind, _, msg in changes:
        print(f"  {kind:6s} {msg}")
    real = [c for c in changes if c[0] != "skip"]
    if not real:
        print("nothing to change")
        return 0
    if "--apply" not in argv:
        print(f"\nDRY RUN: {len(real)} change(s) planned, nothing written. Add --apply to write them.")
        return 0
    n_ins, n_upd = apply(cfg, real)
    print(f"\napplied: {n_ins} inserted, {n_upd} updated. Re-pull with query-logs.py to verify.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
