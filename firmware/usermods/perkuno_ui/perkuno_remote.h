// Remote control of the decoration through the Perkuno relay (see docs: relay/server.mjs for the protocol).
// The decoration opens an outgoing TLS WebSocket; nothing is opened on the home router. Off by default.
#pragma once
#include "wled.h"

extern const char perkunoFwVersion[];  // defined in perkuno_ui.cpp

namespace PerkunoRemote {
void loop();               // call from the usermod loop (main task)
bool enabled();
void setEnabled(bool on);  // home network only
void requestPair();        // home network only: asks the relay for a one-time pairing code
void unlinkAll();          // home network only: new key = new identity, every paired phone loses access
bool handlingRemote();     // true while a request that came through the relay is being executed
void onStateChange();      // schedules a state push to the paired phones
void addInfo(JsonObject perkuno);
void readConfig(JsonObject top);
void addConfig(JsonObject top);
}  // namespace PerkunoRemote
