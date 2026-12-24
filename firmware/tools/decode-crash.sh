#!/usr/bin/env bash
# Turns the crash note of a decoration (relay log "crash=[…]", /json/info → perkuno.boot.crash) into source lines.
#   firmware/tools/decode-crash.sh "0.8.2 mdns 0 fault:28 00000004 400d27c6,400d5a11"
# Needs the .elf of exactly that version in firmware/out/ (kept there for every release).
set -euo pipefail
[[ $# -eq 1 ]] || { sed -n 2,4p "$0"; exit 1; }
read -r VER TASK CORE WHAT ADDR PCS <<<"$1"
[[ "$VER" =~ ^[0-9][0-9A-Za-z.-]*$ && "$PCS" =~ ^[0-9a-f,]+$ ]] || { echo "not a crash note: $1" >&2; exit 1; }
ELF="$(ls "$(dirname "$0")/../out/perkuno-slwf03-fw$VER-"*.elf 2>/dev/null | head -n 1 || true)"
[[ -f "$ELF" ]] || { echo "no .elf of $VER in firmware/out" >&2; exit 1; }
CORE_DIR="${PLATFORMIO_CORE_DIR:-$HOME/.platformio}"
echo "$VER: task $TASK on core $CORE, $WHAT (fault:28 read / 29 write / 20 jump to a bad address), address 0x$ADDR"
for pc in ${PCS//,/ }; do "$CORE_DIR/packages/toolchain-xtensa-esp32/bin/xtensa-esp32-elf-addr2line" -pfiaC -e "$ELF" "0x$pc"; done
