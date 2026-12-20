// Model profile, see perkuno_model.h.
#include "perkuno_model.h"

namespace {

// The layout as WLED's own cfg.json writes it (read back from the first Aurora, 2026-12-20).
const char PROFILE[] PROGMEM =
    "{\"hw\":{\"led\":{\"total\":40,\"maxpwr\":850,\"fps\":42,\"rgbwm\":255,\"cct\":false,\"cr\":false,\"ic\":false,\"cb\":0,"
    "\"matrix\":{\"mpc\":1,\"panels\":[{\"b\":false,\"r\":false,\"v\":true,\"s\":true,\"x\":0,\"y\":0,\"h\":10,\"w\":4}]},"
    "\"ins\":[{\"start\":0,\"len\":40,\"pin\":[16],\"order\":0,\"rev\":false,\"skip\":0,\"type\":22,\"ref\":false,"
    "\"rgbwm\":0,\"freq\":0,\"maxpwr\":0,\"ledma\":55,\"drv\":0,\"text\":\"\"}]}}}";

constexpr uint16_t LEDS = 40, MAX_MA = 850;
constexpr uint8_t PIN = 16, TYPE = 22 /* WS2812 RGB */, ORDER = 0 /* GRB */, MA_PER_LED = 55, COLS = 4, ROWS = 10;
constexpr uint8_t SEG_MAP = M12_pBar;  // effect over the 10 LEDs of a strip, the same on all four
constexpr uint8_t MAX_TRIES = 2;       // restarts in a row without success: stop and report, never loop

// Survives a software restart (not a power cut): counts restarts made by the profile in a row.
RTC_NOINIT_ATTR uint32_t rtcTries;
RTC_NOINIT_ATTR uint32_t rtcMagic;
constexpr uint32_t MAGIC = 0x5051C4A4;

bool ok = true;            // the running layout is the model's
bool gaveUp = false;       // MAX_TRIES restarts did not help (shown in /json/info, LEDs keep working)
const char *why = "";      // first mismatch found (for /json/info)
unsigned long nextCheck = 0;
bool segDue = true;

bool layoutOk() {
  if (BusManager::getNumBusses() != 1) return why = "busses", false;
  const Bus *b = BusManager::getBus(0);
  if (!b) return why = "bus", false;
  uint8_t pins[5] = {255, 255, 255, 255, 255};
  b->getPins(pins);
  if (b->getStart() != 0 || b->getLength() != LEDS) return why = "length", false;
  if (pins[0] != PIN) return why = "pin", false;
  if (b->getType() != TYPE || (b->getColorOrder() & 0x0F) != ORDER) return why = "type", false;
  if (b->getLEDCurrent() != MA_PER_LED || BusManager::ablMilliampsMax() != MAX_MA) return why = "current", false;
#ifndef WLED_DISABLE_2D
  if (!strip.isMatrix || strip.panel.size() != 1) return why = "matrix", false;
  const auto &p = strip.panel[0];
  if (p.width != COLS || p.height != ROWS || !p.vertical || !p.serpentine || p.bottomStart || p.rightStart || p.xOffset || p.yOffset)
    return why = "panel", false;
#endif
  why = "";
  return true;
}

// Writes the profile through WLED's own config reader (the same path as POST /json/cfg), saves cfg.json
// and restarts: the bus is re-created in this loop, the matrix is set up at boot.
void applyProfile() {
  if (!requestJSONBufferLock(JSON_LOCK_SETTINGS)) { nextCheck = millis() + 500; return; }
  pDoc->clear();
  const DeserializationError e = deserializeJson(*pDoc, FPSTR(PROFILE));
  if (!e) deserializeConfig(pDoc->as<JsonObject>());
  releaseJSONBufferLock();
  if (e) { gaveUp = true; why = "profile"; return; }
  // a new or reset decoration is called after its model; a name the owner gave stays
  if (!strcmp(serverDescription, "WLED")) strlcpy(serverDescription, PERKUNO_MODEL_NAME, sizeof(serverDescription));
  rtcMagic = MAGIC;
  rtcTries++;
  configNeedsWrite = true;
  doReboot = true;
}

void refuseLedSettings(AsyncWebServerRequest *request) {
  request->send(403, F("text/plain; charset=utf-8"),
                F("LED nustatymai priklauso modeliui " PERKUNO_MODEL_CODE " (" PERKUNO_MODEL_NAME ") ir yra užrakinti. "
                  "Gamyklinis atstatymas (mygtukas 10 s) grąžina modelio nustatymus.\n"
                  "LED settings belong to model " PERKUNO_MODEL_CODE " and are locked."));
}

}  // namespace

namespace PerkunoModel {

void setup() {
  if (rtcMagic != MAGIC) { rtcMagic = MAGIC; rtcTries = 0; }  // power-on: RTC memory holds garbage
  server.on(F("/settings/leds"), HTTP_POST, refuseLedSettings);
  nextCheck = millis() + 4000;  // buses and matrix are set up in beginStrip(), after usermod setup()
}

void loop() {
  if (gaveUp || doReboot || (long)(millis() - nextCheck) < 0) return;
  nextCheck = millis() + 2000;
  ok = layoutOk();
  if (ok) {
    rtcTries = 0;
    if (segDue) {
      segDue = false;
      Segment &s = strip.getMainSegment();
      if (s.is2D() && s.map1D2D != SEG_MAP) { s.map1D2D = SEG_MAP; stateChanged = true; }
    }
    return;
  }
  if (rtcTries >= MAX_TRIES) { gaveUp = true; return; }
  applyProfile();
}

void onStateChange() { segDue = true; }

void addInfo(JsonObject &perkuno) {
  JsonObject m = perkuno.createNestedObject(F("model"));
  m[F("code")] = F(PERKUNO_MODEL_CODE);
  m[F("name")] = F(PERKUNO_MODEL_NAME);
  m[F("ok")] = ok && !gaveUp;
  if (!ok || gaveUp) m[F("why")] = why;
}

}  // namespace PerkunoModel
