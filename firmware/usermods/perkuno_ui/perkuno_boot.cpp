#include "perkuno_boot.h"
#include "perkuno_crash.h"
#include "perkuno_remote.h"  // perkunoFwVersion
#include <esp_system.h>
#include "esp32/rom/rtc.h"

namespace {

// Keeps its content over a crash, a watchdog or a software restart; holds garbage after a power cut.
RTC_NOINIT_ATTR uint32_t rtcMagic;
RTC_NOINIT_ATTR uint32_t rtcCount;    // restarts since the power came
RTC_NOINIT_ATTR uint32_t rtcUptime;   // seconds, written while running
RTC_NOINIT_ATTR uint32_t rtcStage;
constexpr uint32_t MAGIC = 0x5051B008;  // another value whenever the RTC variables of the firmware change (their addresses move)

const char *why = "";
uint32_t count = 0, before = 0, stageBefore = 0;
unsigned long next = 0;

const char *reason() {
  // the brown-out detector is not always reported by esp_reset_reason() (same check as WLED util.cpp rebootReason())
  if (rtc_get_reset_reason(0) == RTCWDT_BROWN_OUT_RESET || rtc_get_reset_reason(1) == RTCWDT_BROWN_OUT_RESET) return "brownout";
  switch (esp_reset_reason()) {
    case ESP_RST_POWERON: return "power";
    case ESP_RST_EXT: return "pin";
    case ESP_RST_SW: return "restart";     // asked for: update, settings, unlock
    case ESP_RST_PANIC: return "panic";
    case ESP_RST_INT_WDT: return "int_wdt";
    case ESP_RST_TASK_WDT: return "task_wdt";
    case ESP_RST_WDT: return "wdt";
    case ESP_RST_BROWNOUT: return "brownout";
    default: return "other";
  }
}

}  // namespace

namespace PerkunoBoot {

void setup() {
  why = reason();
  PerkunoCrash::setup(perkunoFwVersion);
  if (rtcMagic == MAGIC) {
    count = ++rtcCount;
    before = rtcUptime;
    stageBefore = rtcStage;
  } else {
    rtcMagic = MAGIC;
    rtcCount = 0;
    // First start right after an update from a build with another memory layout: WLED's note "this is a new firmware, on a
    // crash loop go back to the previous one" was written to the old address. Written again, or a crash loop would
    // reset the settings first.
    if (esp_reset_reason() == ESP_RST_SW) bootloopCheckOTA();
  }
  rtcUptime = 0;
  rtcStage = IDLE;
}

void loop() {
  if ((long)(millis() - next) < 0) return;
  next = millis() + 1000;
  rtcUptime = millis() / 1000;
}

void stage(Stage s) { rtcStage = s; }

void addInfo(JsonObject perkuno) {
  static const char *const stages[] = {"idle", "clock", "tls", "upgrade", "online", "closing"};
  JsonObject b = perkuno.createNestedObject(F("boot"));
  b[F("why")] = why;
  b[F("n")] = count;
  b[F("prev")] = before;
  if (count && stageBefore < 6) b[F("at")] = stages[stageBefore];
  b[F("low")] = heap_caps_get_minimum_free_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);  // same kind of memory as info.freeheap
  if (PerkunoCrash::last()[0]) {
    b[F("crash")] = PerkunoCrash::last();  // decode: perkuno_crash.h
    b[F("ago")] = PerkunoCrash::ago();
  }
}

}  // namespace PerkunoBoot
