#!/usr/bin/env bash
# Build the Perkuno WLED firmware for SLWF-03 with the web UI embedded.
#   firmware/build.sh            build web UI, then firmware
#   firmware/build.sh --no-web   reuse web/dist/index.htm.gz
# Output: firmware/out/perkuno-slwf03-fw<ver>-wled<ver>-ui<ver>.bin (+ .sha256)
set -euo pipefail

FW="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$FW/.." && pwd)"
PIO="${PIO:-pio}"
ENV_NAME=perkuno_slwf03

if [[ "${1:-}" != "--no-web" ]]; then
  (cd "$ROOT/web" && npm run build >/dev/null)
fi

[[ -f "$FW/wled/wled00/wled.h" ]] || { echo "firmware/wled missing: git submodule update --init --depth 1" >&2; exit 1; }
WLED_TAG="$(git -C "$FW/wled" describe --tags --exact-match 2>/dev/null || true)"
if [[ -z "$WLED_TAG" ]]; then
  # A fresh shallow submodule checkout has no tags; fall back to WLED's own package.json version.
  WLED_TAG="v$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$FW/wled/package.json")"
fi
echo "WLED $WLED_TAG @ $(git -C "$FW/wled" rev-parse --short HEAD)"

python3 "$FW/tools/gen_ui_header.py" "$ROOT/web/dist/index.htm.gz" "$FW/usermods/perkuno_ui/perkuno_ui_data.h"
sed "s|@FIRMWARE_DIR@|$FW|g" "$FW/platformio_override.ini" > "$FW/wled/platformio_override.ini"

# PERKUNO_FW_SUFFIX=-rc1 firmware/build.sh  → version "x.y.z-rc1" (same code; used to test the in-UI update path)
SUFFIX="${PERKUNO_FW_SUFFIX:-}"
if [[ -n "$SUFFIX" ]]; then export PLATFORMIO_BUILD_FLAGS="-D PERKUNO_FW_SUFFIX=\\\"$SUFFIX\\\""; fi
(cd "$FW/wled" && "$PIO" run -e "$ENV_NAME")

UI_VER="$(sed -n 's/^#define PERKUNO_UI_VERSION "\(.*\)"$/\1/p' "$FW/usermods/perkuno_ui/perkuno_ui_data.h")"
FW_VER="$(sed -n 's/^#define PERKUNO_FW_VERSION "\([^"]*\)".*$/\1/p' "$FW/usermods/perkuno_ui/perkuno_ui.cpp")$SUFFIX"
mkdir -p "$FW/out"
OUT="$FW/out/perkuno-slwf03-fw${FW_VER}-wled${WLED_TAG#v}-ui${UI_VER}.bin"
cp "$FW/wled/.pio/build/$ENV_NAME/firmware.bin" "$OUT"
(cd "$FW/out" && sha256sum "$(basename "$OUT")" > "$(basename "$OUT").sha256")
echo "OK $OUT ($(stat -c %s "$OUT") B)"
cat "$OUT.sha256"
