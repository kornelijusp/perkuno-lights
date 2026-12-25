# Perkuno Lights

A simpler, nicer control page for Perkuno LED decorations, built on stable [WLED](https://github.com/wled/WLED).

- **`web/`** – the web UI (Svelte 5 + TypeScript), Scandinavian minimal look, light and dark. Three tabs:
  *Home* (on/off, brightness, favourites, colour, sleep timer), *Scenes* (ready scenes, effects, own scenes, star to
  favourite) and *Tune* (only the sliders, colours and palettes the current effect really uses). Several decorations
  can be controlled together (WLED UDP sync). Lithuanian and English. It talks to WLED only through its JSON API and
  WebSocket; the built page is a single ~45 KB gzip file.
- **`firmware/`** – unmodified WLED **v16.0.1** (git submodule) plus the `perkuno_ui` usermod, which serves the UI
  from firmware flash so it **survives a factory reset**. The stock WLED UI stays at `/?wled`, settings at `/settings`.
  It also **remembers the last state** (on/off, colour, effect, brightness) and restores it after a power cut, and
  starts a new or factory-reset decoration with the *Candles* look.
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
In development. Tested on a real A1-SLWF-03 (WLED 16.0.1 + `perkuno_ui`): UI, stock
UI at `/?wled`, JSON API, WebSocket, settings kept across firmware updates, last state restored after reboots.

Since 0.5.1 also verified on the controller: the redesigned UI, favourites stored on the device, the tuning
parameters and two firmware updates made from the web UI itself. Not yet verified on hardware: the Candles default
after a factory reset and sync between two real decorations (only one exists so far).

Since 0.6.1 verified on the controller: control away from home (pairing, control, live state, firmware update
through the relay). Not yet verified: long runs (days) with the connection on.

## Control away from home (firmware 0.6.1+, optional)
Off by default. When the owner switches it on (*Tune* → **Control away from home**), the decoration opens one outgoing
encrypted connection (TLS, certificate and host name verified) to the relay `lights.perkuno.eu`, run by Perkuno.
While the switch is off the decoration contacts nothing on the internet.

- Pairing needs no account: at home press **Link a phone** and open the link (or scan the QR code with another phone).
  The code works once and is valid for 10 minutes. Do not share the link.
- A linked phone can do what the page does at home, settings and firmware update included. Linking a phone, unlinking
  all phones and the switch itself work only on the home network.
- The relay stores the SHA-256 of each phone token and, per decoration, an id derived from its random key, its name and
  firmware version. Commands and state pass through it and are not stored. The decoration's key never leaves the
  decoration except over that connection, and it is not readable from the home network.
- To end access: **Unlink all phones** at home (the decoration takes a new key), **Unlink this phone** on the phone,
  or a factory reset. Switching the feature off disconnects the decoration.
- The relay's source is not part of this repository yet. Without it the firmware can be built with another host:
  `-D PERKUNO_RELAY_HOST=\"your.host\"`, or without the feature by removing `-D PERKUNO_REMOTE`.

## Updates
From firmware 0.5.0 on: *Tune* → **Check for updates** → **Update**. The phone downloads the firmware from the
[`ota` branch](https://github.com/kornelijusp/perkuno-lights/tree/ota), checks its size and SHA-256, uploads it to
the decoration's `/update` endpoint and waits for the new version (about 25 s; scenes and settings are kept).
The decoration does not fetch updates itself; the page looks for a new version at most once a day.

Older versions, or by hand: download the `.bin` from the releases and upload it at `http://<device>/update`.
WLED's own "Auto update" button on that page does not work for this repository (it downloads through a WLED-only proxy).

## Lietuviškai
Paprastas ir gražus Perkuno LED dekoracijų valdymo puslapis, veikiantis ant stabilaus WLED. UI įdėtas į firmware,
todėl išlieka ir po gamyklinio atstatymo. Dingus elektrai dekoracija grįžta į paskutinę būseną. Valdymas namų Wi-Fi tinkle; nuo 0.6.1 pasirinktinai ir ne namuose („Nustatymai“ → „Valdymas ne namuose“, numatyta išjungta, susiejama programėlėje „Perkuno Lights“ su paskyra). Pilnas WLED – adresu `/?wled`.

## License
[EUPL-1.2](LICENSE), copyright notices in [NOTICE](NOTICE). WLED itself is EUPL-1.2, © Christian Schwinne and individual WLED contributors.
Perkuno Lights is not affiliated with the WLED project or SMLIGHT.
