// "Only my account" (owner decision 2026-12-19): when the owner switches it on in the Perkuno Lights app, the
// decoration obeys only phones signed in to the owner's account or an account it is shared with – also at home.
// Details and threat model: perkuno_lock.cpp. Needs the relay connection (PERKUNO_REMOTE): the relay knows who
// owns the decoration; the decoration only knows its lock key.
#pragma once
#include "wled.h"

extern const char perkunoFwVersion[];  // defined in perkuno_ui.cpp

namespace PerkunoLock {
void setup();                   // usermod setup(): before WLED registers its own web handlers
void loop();                    // usermod loop(): keeps the other ways in closed, sync between own decorations
bool locked();
// Called from the relay connection only (perkuno_remote.cpp), never from the home network:
const char *enable();           // new lock key, returned for the relay
void disable();                 // unlocked; the decoration restarts to get its own settings back
const char *rotate();           // new key: everyone must fetch it again from the relay
void setPeers(JsonArray ips, const char *groupKey);  // the owner's other decorations (sync)
void onStateChange(uint8_t mode);
void addInfo(JsonObject perkuno);  // /json/info → perkuno.lock
}  // namespace PerkunoLock
