#!/usr/bin/env bash
# Įkelia paprastą UI į WLED valdiklį (WLED 16.x failų sistema):
#   http://<host>/          → paprastas UI (/index.htm.gz)
#   http://<host>/wled.htm  → originalus WLED UI (kopija, paimta iš to paties įrenginio prieš įkeliant)
#   http://<host>/settings  → WLED nustatymai, nepaliesti
#
# Naudojimas:
#   tools/install-device.sh <host[:port]>              įdiegti / atnaujinti (pirma: npm run build)
#   tools/install-device.sh <host[:port]> --uninstall  grąžinti WLED UI (ištrina /index.htm.gz ir /wled.htm.gz)
#   tools/install-device.sh <host[:port]> --dry-run    tik parodo, ką darytų
#
# Prielaidos: įrenginys tame pačiame tinkle; WLED nustatymuose nėra PIN užrakto (kitaip /upload grąžina 401).
# Atsarginė kopija: backups/<host>-<laikas>/ (esamas paprastas UI, jei buvo, ir originalaus WLED UI kopija).
set -euo pipefail

HOST="${1:?Nurodykite įrenginio adresą, pvz. 192.168.1.50}"
MODE="${2:-install}"
BASE="http://${HOST}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"
DIST="${HERE}/dist/index.htm.gz"
HOSTKEY="${HOST//[:\/]/_}"
BK="${HERE}/backups/${HOSTKEY}-$(date +%Y%m%d-%H%M%S)-$$"
CURL=(curl -fsS -m 20)

say() { printf '%s\n' "$*"; }
die() { printf 'KLAIDA: %s\n' "$*" >&2; exit 1; }
run() { if [[ "$MODE" == "--dry-run" ]]; then say "  (dry-run) $*"; else "$@"; fi; }

json_field() { python3 -c "import json,sys; d=json.load(sys.stdin); print(eval(sys.argv[1], {}, {'d': d}))" "$1"; }

INFO="$("${CURL[@]}" "${BASE}/json/info")" || die "${BASE} neatsako (/json/info)"
NAME="$(json_field 'd.get("name","?")' <<<"$INFO")"
VER="$(json_field 'd.get("ver","?")' <<<"$INFO")"
FS_FREE_KB="$(json_field 'd.get("fs",{}).get("t",0)-d.get("fs",{}).get("u",0)' <<<"$INFO")"
say "Įrenginys: ${NAME} · WLED ${VER} · laisva FS ~${FS_FREE_KB} KB"
[[ "$VER" == 16.* ]] || say "ĮSPĖJIMAS: išbandyta su WLED 16.x, šis įrenginys turi ${VER}."

LIST="$(curl -sS -m 10 -w '\n%{http_code}' "${BASE}/edit?func=list")"
CODE="${LIST##*$'\n'}"; LIST="${LIST%$'\n'*}"
[[ "$CODE" == "401" ]] && die "WLED nustatymai užrakinti PIN kodu – atrakinkite (Settings → Security) ir kartokite."
[[ "$CODE" == "200" ]] || die "/edit?func=list grąžino HTTP ${CODE}"
has() { python3 -c "import json,sys; d=json.load(sys.stdin); print(any(f['name'].lstrip('/')==sys.argv[1].lstrip('/') for f in d))" "$1" <<<"$LIST"; }

delete_file() { # $1 = /path
  if [[ "$(has "$1")" == "True" ]]; then run "${CURL[@]}" -o /dev/null "${BASE}/edit?func=delete&path=$1" && say "  ištrinta $1"; fi
}
upload() { # $1 local file, $2 device path
  if [[ "$MODE" == "--dry-run" ]]; then say "  (dry-run) įkeltų $1 → $2"; return; fi
  "${CURL[@]}" -o /dev/null -F "data=@$1;filename=$2" "${BASE}/upload"
  say "  įkelta $2 ($(wc -c <"$1") B)"
}
fetch() { "${CURL[@]}" --compressed "$1"; } # whole body first: `curl | grep -q` fails under pipefail (SIGPIPE)
contains() { local body; body="$(fetch "$1")" || return 1; grep -qi -- "$2" <<<"$body"; }
prune_backups() { # keep the 3 newest backup generations of this device
  local old
  old="$(ls -1dt "${HERE}/backups/${HOSTKEY}-"* 2>/dev/null | tail -n +4)" || true
  [[ -z "$old" ]] && return 0
  while IFS= read -r d; do rm -r -- "$d"; done <<<"$old"
  say "  senos atsarginės kopijos pašalintos: $(wc -l <<<"$old")"
}

[[ "$MODE" == "--dry-run" ]] || mkdir -p "$BK"
if [[ "$MODE" != "--dry-run" && "$(has /index.htm.gz)" == "True" ]]; then
  "${CURL[@]}" -o "${BK}/index.htm.gz" "${BASE}/edit?func=download&path=/index.htm.gz"
  say "Atsarginė kopija: ${BK}/index.htm.gz"
fi

if [[ "$MODE" == "--uninstall" ]]; then
  delete_file /index.htm.gz
  delete_file /index.htm
  delete_file /wled.htm.gz
  [[ "$MODE" == "--dry-run" ]] && exit 0
  if contains "${BASE}/" 'name="led-valdymas"'; then die "/ vis dar rodo paprastą UI"; fi
  say "Grąžintas originalus WLED UI: ${BASE}/"
  exit 0
fi

[[ -s "$DIST" ]] || die "Nėra ${DIST} – paleiskite: npm run build"
SIZE_KB=$(( ($(wc -c <"$DIST") + 1023) / 1024 ))
(( SIZE_KB * 2 + 80 < FS_FREE_KB )) || die "Per mažai vietos FS (reikia ~$((SIZE_KB * 2 + 80)) KB, yra ${FS_FREE_KB} KB)"

say "1/4 Paimama originalaus WLED UI kopija"
delete_file /index.htm.gz   # kad / laikinai grąžintų įmontuotą WLED UI
delete_file /index.htm
if [[ "$MODE" != "--dry-run" ]]; then
  "${CURL[@]}" -H 'Accept-Encoding: gzip' -o "${BK}/wled-builtin.htm.gz" "${BASE}/"
  [[ "$(head -c2 "${BK}/wled-builtin.htm.gz" | od -An -tx1 | tr -d ' \n')" == "1f8b" ]] || die "WLED UI kopija ne gzip formato"  # BSD od spaces bytes differently
  [[ "$(gzip -dc "${BK}/wled-builtin.htm.gz" | grep -ci 'wled')" -gt 0 ]] || die "WLED UI kopijoje nėra žodžio WLED"  # grep -c reads all input (no SIGPIPE under pipefail)
fi
say "2/4 Įkeliama /wled.htm.gz"
upload "${BK}/wled-builtin.htm.gz" /wled.htm.gz
say "3/4 Įkeliamas paprastas UI /index.htm.gz"
upload "$DIST" /index.htm.gz
[[ "$MODE" == "--dry-run" ]] && exit 0

say "4/4 Patikra"
contains "${BASE}/" 'name="led-valdymas"' || die "/ nerodo naujo UI"
contains "${BASE}/wled.htm" 'wled' || die "/wled.htm neatsako"
contains "${BASE}/json/state" '"seg"' || die "/json/state neatsako"
prune_backups
say "Paruošta: ${BASE}/ (paprastas UI) · ${BASE}/wled.htm (WLED UI) · atšaukti: $0 ${HOST} --uninstall"
