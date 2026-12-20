#pragma once
// Model profile: the LED hardware of one Perkuno product, built into the firmware.
//
// The decoration always runs the LED layout of its model: on the first start, after a factory
// reset (which formats the filesystem) and whenever something else changed it (WLED settings page,
// /json/cfg, Home Assistant…), the profile is written back and the controller restarts once.
// Changing it is possible only by building another model. POST /settings/leds is refused.
//
// Model AUR-Q4 "Aurora Quad": 4 WS2812B strips × 10 LEDs on GPIO16, wired in a snake (one 40-LED
// chain, a 4×10 matrix with vertical serpentine panels), 55 mA per LED, limit 850 mA in total.
// The effect is calculated over 10 LEDs and the same picture runs on all four strips
// (segment 1D→2D mapping "Bar", m12 = 1).
#include "wled.h"

#ifndef PERKUNO_MODEL_CODE
#define PERKUNO_MODEL_CODE "AUR-Q4"
#define PERKUNO_MODEL_NAME "Aurora Quad"
#endif

namespace PerkunoModel {
void setup();                       // before initServer(): the refusal of the LED settings form
void loop();                        // checks the layout a few seconds after boot, then every 2 s
void onStateChange();               // keeps the segment mapping of the model
void addInfo(JsonObject &perkuno);  // /json/info perkuno.model {code, name, ok}
}  // namespace PerkunoModel
