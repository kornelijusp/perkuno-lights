# Perkuno firmware (stable WLED + built-in UI)

Unmodified stable WLED (`wled/`, git submodule pinned to tag **v16.0.1**) plus our usermod `usermods/perkuno_ui`,
which serves the Perkuno web UI at `/` straight from firmware flash. A WLED factory reset formats only the
filesystem, so the UI survives it.

## How it works
- WLED factory reset (button 0 held > 10 s, or Settings → Security → Factory reset) calls `WLED_FS.format()`
  (`wled00/button.cpp`, `wled00/set.cpp`). A UI uploaded as `/index.htm.gz` would be lost; firmware content is not.
- Usermod `setup()` runs before `initServer()` (`wled00/wled.cpp`), and ESPAsyncWebServer uses the first matching
  handler, so our `/` handler wins without touching WLED core files.
- A filter lets these requests fall through to WLED's own `/` handler: `/?wled` (stock WLED UI for service),
  the first-run Wi-Fi welcome page, and the AP-mode captive portal.
- `/json/info` gets `"perkuno": {"ui", "fw", "full": "/?wled", "remember", "saves"}`; the UI uses `full` for its "full WLED" link.
- **Last-state memory (fw 0.3.0):** any state change (on/off, brightness, colours, effect, palette, speed, intensity)
  schedules a full `savePreset()` into hidden preset 250 after 10 s without further changes; after a power cut the first
  `loop()` applies it. The usermod loop runs before `handlePresets()`, so WLED's own boot preset never flashes up.
  An "off" state is remembered as off. Not saved while a playlist runs. WLED's stock `usermod_v2_auto_save` is not used
  because it ignores colour-only changes. Switch off: `POST /json/state {"perkuno":{"remember":false}}` (kept in `cfg.json`).
- **Default look (fw 0.4.0):** when nothing is remembered and the owner has set no boot preset (new decoration,
  factory reset), the first `loop()` switches the main segment to *Candle Multi* in warm orange – the same values as
  the "Candles" scene in the web UI. Not yet verified with a real factory reset.
- **Update page:** `-D WLED_REPO` points `http://<device>/update` ("Latest version" link) to this repository. Without
  it WLED records the remote of the directory it is built in, i.e. the WLED submodule (`wled/WLED`). WLED's
  "Auto update" button still cannot install from here: it downloads through `download.wled.me`, which serves WLED's
  own releases only. Use the Update button of the Perkuno UI instead (fw 0.5.0+): the browser reads
  `<release name>.json` from the repository's `ota` branch, verifies the binary's size and SHA-256 and posts it to
  `/update`. Publish with `scripts/publish-ota.sh` – only a build that has run on a real controller.
- `PERKUNO_FW_SUFFIX=-rc1 firmware/build.sh` builds the same code as version `x.y.z-rc1`; flashing it first lets the
  final `x.y.z` be installed through the UI, which tests the update path on real hardware.
- Defaults after a factory reset come from build flags in `platformio_override.ini`.

## Layout
- `wled/` – WLED source, **never edited** (the build copies a gitignored `platformio_override.ini` into it).
- `usermods/perkuno_ui/` – the usermod (`perkuno_ui.cpp`, `library.json`); `perkuno_ui_data.h` is generated.
- `platformio_override.ini` – env `perkuno_slwf03`, based on WLED's `esp32dev_16M` (16 MB flash,
  partition table `tools/WLED_ESP32_16MB_9MB_FS.csv`, the same layout as the SMLIGHT A1-SLWF-03).
- `tools/gen_ui_header.py` – `web/dist/index.htm.gz` → PROGMEM array (version, sha256, ETag).
- `usermods/perkuno_ui/perkuno_crash.cpp` – remembers where the firmware crashed (`/json/info` → `perkuno.boot.crash`);
  `tools/decode-crash.sh "<note>"` turns it into source lines with the `.elf` of that version (keep it for every release).
- `test/mdns_crash/run.sh` – emulator test (Espressif QEMU) of the mDNS crash wled/WLED#6005 and of the crash note.
- `build.sh` – web UI build → header → `pio run -e perkuno_slwf03` → `out/perkuno-slwf03-fw<ver>-wled<ver>-ui<ver>.bin` + `.sha256`.

## Defaults after a factory reset (A1-SLWF-03)
| Setting | Value |
|---|---|
| LED output | GPIO16, WS2812B (type 22), 12 LEDs |
| Current limit | 850 mA (USB-C powered decoration) |
| Button / IR | GPIO26 push (active high) / GPIO4, type 8 |
| Microphone (audioreactive) | I2S SD 32, WS 15, SCK 14 |
| Name / AP | `Aurora` / `Perkuno-XXXXXX` (last MAC digits) |
| Last-state memory | on, 10 s quiet time, preset 250 (`PERKUNO_REMEMBER_*` build flags) |
| Release name | `PERKUNO_SLWF03` |

## Build
Requirements: PlatformIO Core 6.x, Node.js + npm (WLED's build also bundles its own UI), git, python3.
```bash
git submodule update --init --depth 1
firmware/build.sh              # web UI + firmware
firmware/build.sh --no-web     # reuse web/dist/index.htm.gz
PIO=/path/to/pio firmware/build.sh   # if pio is not on PATH
```

## Flash over the network (OTA)
```bash
# first time, coming from another firmware (e.g. the SMLIGHT factory build): WLED rejects a different
# release name, so skip the check once; the skipValidation field must come before the file
curl -F skipValidation=1 -F update=@perkuno-slwf03-fw0.5.1-wled16.0.1-ui0.5.1.bin http://<device>/update
# later updates (same release name)
curl -F update=@<new>.bin http://<device>/update
```
- Before flashing, download `cfg.json`, `presets.json` and `ir.json` (`http://<device>/edit?func=download&path=/cfg.json`).
- If the device's filesystem still has `/index.htm.gz` or `/wled.htm.gz` from an earlier filesystem install,
  delete them (`/edit?func=delete&path=/index.htm.gz`): WLED's own `/` handler, and so `/?wled`, serves a
  filesystem `/index.htm` first.
- Roll back: `http://<device>/update?revert` boots the previous OTA slot (until the next OTA).

## New WLED release
```bash
cd firmware/wled && git fetch --depth 1 origin tag vX.Y.Z && git checkout vX.Y.Z && cd ../..
firmware/build.sh && git add firmware/wled && git commit -m "WLED vX.Y.Z"
```
Then test on a real controller, and check that the `esp32dev_16M` env and the usermod API did not change.

## License
WLED is EUPL-1.2 (© Christian Schwinne and WLED contributors). This usermod, build configuration and the web UI are
EUPL-1.2 too; see `../LICENSE`.
