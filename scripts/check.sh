#!/bin/bash
# Every check in one go. Changes nothing. Run: scripts/check.sh
# The last part compares what is live (server, this Mac, site) with these files: "OLD" there
# means it still has to be put live.
cd "$(dirname "$0")/.." || exit 1
bad=0
run() { # name, command...
  local name=$1 out; shift
  if out=$("$@" 2>&1); then echo "ok    $name"; else echo "FAIL  $name"; echo "$out" | tail -25; bad=1; fi
}
same() { # name, mine, live
  if [ -n "$2" ] && [ "$2" = "$3" ]; then echo "ok    live: $1"; else echo "OLD   live: $1 (here ${2:-nothing}, live ${3:-no answer})"; bad=1; fi
}
sum() { shasum -a 256 "$1" 2>/dev/null | cut -c1-12; }
main_js() { grep -o 'assets/index-[^"]*\.js' | head -1; }

run "tests and server bundles" npm --prefix next test
run "type check and build" npm --prefix next run build
run "weight import" python3 -B scripts/test_import_weights.py
# This repo is public.
run "no key or mail address in the files" bash -c "! git grep -nIE 'sb_secret_[A-Za-z0-9]{8}|sk-ant-[A-Za-z0-9]|eyJ[A-Za-z0-9_-]{20,}\.eyJ|BEGIN [A-Z ]*PRIVATE KEY|[a-z0-9._-]+@(gmail|edu\.escp|icloud)\.'"
backup=~/Library/Scripts/edwin-launchd/saulog_os_backup.py
[ -f "$backup" ] && run "backup and its alarms" python3 -B "$backup" --selftest

mac=~/Library/Application\ Support/saulog-food
for f in food-worker.mjs food-photos.mjs; do same "$f on this Mac" "$(sum "scripts/$f")" "$(sum "$mac/$f")"; done
key=$(grep -o 'sb_publishable_[A-Za-z0-9_-]*' next/src/lib/supabase.ts | head -1) # public, the app sends it too
same "food-parse on the server" \
  "$(sed -n 's/.*VERSION = "\([0-9a-f]*\)".*/\1/p' supabase/functions/food-parse/bundled.ts)" \
  "$(curl -s -m 20 -o /dev/null -D - -H "apikey: $key" https://dmyelqbeifdirjpqvhsl.supabase.co/functions/v1/food-parse | tr -d '\r' | sed -n 's/^x-version: //p')"
same "the app" "$(main_js < next/dist/index.html)" "$(curl -s -m 20 https://firesmasher.github.io/saulog-os/next/ | main_js)"
exit $bad
