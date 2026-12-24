// Why this run of the decoration began: a restart looks just like a lost connection from outside, and WLED tells the
// reason only once, to whoever asks first. Shown in /json/info → perkuno.boot and written to the relay's log.
#pragma once
#include "wled.h"

namespace PerkunoBoot {
// What the relay task is doing; kept over a crash, so the next run can say where it happened.
enum Stage : uint8_t { IDLE, CLOCK, TLS, UPGRADE, ONLINE, CLOSING };
void setup();             // first thing in the usermod setup
void loop();              // main task
void stage(Stage s);      // relay task
void addInfo(JsonObject perkuno);
}  // namespace PerkunoBoot
