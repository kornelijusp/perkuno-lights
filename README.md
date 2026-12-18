# Perkuno Lights

A simpler, nicer control page for Perkuno LED decorations, built on stable [WLED](https://github.com/wled/WLED).

- **`web/`** – the web UI (Svelte 5 + TypeScript): on/off, brightness, scenes, colours, effects, sleep timer,
  other decorations on the same network. Lithuanian and English. It talks to WLED only through its JSON API and
  WebSocket; the built page is a single ~35 KB gzip file.
- **`firmware/`** – unmodified WLED **v16.0.1** (git submodule) plus the `perkuno_ui` usermod, which serves the UI
  from firmware flash so it **survives a factory reset**. The stock WLED UI stays at `/?wled`, settings at `/settings`.
  It also **remembers the last state** (on/off, colour, effect, brightness) and restores it after a power cut.
  Details: [`firmware/README.md`](firmware/README.md).

Hardware: SMLIGHT A1-SLWF-03 (ESP32, 16 MB flash, I2S microphone) with BTF-Lighting WS2812B strips.
Control works on the home Wi-Fi only; there is no cloud service.

## Quick start
```bash
git clone --recurse-submodules --shallow-submodules https://github.com/kornelijusp/perkuno-lights.git
cd perkuno-lights/web && npm ci
npm test && npm run check                 # unit tests, type check
npm run build                             # → dist/index.htm.gz
node tools/mock-wled.mjs --port 8901 --serve dist/index.htm.gz   # WLED 16.0.1 mock → http://127.0.0.1:8901/
cd .. && firmware/build.sh                # → firmware/out/*.bin
```
Ready firmware binaries with sha256 are attached to the [releases](https://github.com/kornelijusp/perkuno-lights/releases).
Flashing and rollback: [`firmware/README.md`](firmware/README.md#flash-over-the-network-ota).

Without a firmware change the UI can also be uploaded to a stock WLED filesystem:
`web/tools/install-device.sh <device-ip> --dry-run`, then without `--dry-run` (`--uninstall` restores WLED's UI).
That copy is lost on a factory reset.

## Status
In development. Tested on a real A1-SLWF-03 (WLED 16.0.1 + `perkuno_ui`): UI, stock UI at `/?wled`, JSON API,
WebSocket, settings kept across firmware updates, last state restored after reboots (colour, off state, owner's look).

## Lietuviškai
Paprastas ir gražus Perkuno LED dekoracijų valdymo puslapis, veikiantis ant stabilaus WLED. UI įdėtas į firmware,
todėl išlieka ir po gamyklinio atstatymo. Dingus elektrai dekoracija grįžta į paskutinę būseną. Valdymas tik namų Wi-Fi tinkle. Pilnas WLED – adresu `/?wled`.

## License
[EUPL-1.2](LICENSE), copyright notices in [NOTICE](NOTICE). WLED itself is EUPL-1.2, © Christian Schwinne and individual WLED contributors.
Perkuno Lights is not affiliated with the WLED project or SMLIGHT.
