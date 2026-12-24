#!/usr/bin/env bash
# Repeats the mDNS crash in the ESP32 emulator, with the framework's library ("stock") and with the patched one ("fixed").
#   QEMU=<qemu-system-xtensa from github.com/espressif/qemu/releases> PIO=<pio> firmware/test/mdns_crash/run.sh
set -uo pipefail
cd "$(dirname "$0")"
QEMU="${QEMU:-qemu-system-xtensa}"; PIO="${PIO:-pio}"
"$PIO" run >/tmp/mdns_crash_build.log 2>&1 || { tail -20 /tmp/mdns_crash_build.log; exit 2; }
CORE="${PLATFORMIO_CORE_DIR:-$HOME/.platformio}"
TOOL="$CORE/packages/tool-esptoolpy/esptool.py"; BOOTAPP="$CORE/packages/framework-arduinoespressif32/tools/partitions/boot_app0.bin"
PY="$(dirname "$(command -v "$PIO")")/python"; [[ -x "$PY" ]] || PY=python3
A2L="$CORE/packages/toolchain-xtensa-esp32/bin/xtensa-esp32-elf-addr2line"
for e in ${1:-stock fixed}; do
  B=".pio/build/$e"
  "$PY" "$TOOL" --chip esp32 merge_bin --fill-flash-size 4MB -o "$B/flash.bin" 0x1000 "$B/bootloader.bin" 0x8000 "$B/partitions.bin" 0xe000 "$BOOTAPP" 0x10000 "$B/firmware.bin" >/dev/null || exit 2
  echo "=== $e"
  timeout "${LIMIT:-90}" "$QEMU" -nographic -machine esp32 -drive "file=$B/flash.bin,if=mtd,format=raw" -no-shutdown 2>/dev/null </dev/null > "$B/serial.log" &
  Q=$!
  for _ in $(seq 1 "${LIMIT:-90}"); do sleep 1; grep -q "ALL DONE" "$B/serial.log" && break; done
  kill $Q 2>/dev/null; wait $Q 2>/dev/null
  tr -d '\r' < "$B/serial.log" | grep -aE "^BOOT|^mdns|^MDNS|^Guru|^abort|^ALL|canary|EXCVADDR"
  tr -d '\r' < "$B/serial.log" | grep -a "^BOOT" | grep -aoE "last=\[[^]]+" | while read -r l; do echo "--- $l" | cut -c1-60; "$A2L" -pfC -e "$B/firmware.elf" $(echo "$l" | awk '{print $NF}' | tr , ' ' | sed 's/\b/0x/;s/ / 0x/g') | head -5; done
done
