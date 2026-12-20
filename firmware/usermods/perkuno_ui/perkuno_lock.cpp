// "Only my account": the decoration obeys only phones of the owner's account or of accounts it is shared with.
//
// Who may: decided by the relay (relay/server.mjs) – it knows the owner and the members and hands them the lock key.
// The decoration only holds that key, made here and kept in /perkuno.lock.wsec.json (WLED serves no file whose
// name contains "sec" and /edit refuses "wsec.json"; a factory reset formats the file system → unlocked, owner
// decision). The key changes whenever someone loses access, so a removed member's phone holds a useless key.
//
// At home a phone proves it has the key without sending it: GET /perkuno/nonce → GET /perkuno/login?n=&p=
// with p = HMAC-SHA256(key, "perkuno-login:" + nonce). It gets a session (random, tied to its IP address, 30 min
// idle) and adds ?ps=<session> to every request and to the /ws address. Everything else is answered 401 by a
// handler registered before WLED's own ones (usermod setup() runs before initServer(); ESPAsyncWebServer takes
// the first handler that accepts a request, after all headers are read). The page "/" itself stays reachable: it
// only shows that the decoration is locked.
//
// The other ways in that WLED offers are closed while locked (owner decision "lock everything"): the UDP
// listeners (sync, "JSON/HTTP API over UDP", Hyperion), E1.31/Art-Net/DDP (realtimeOverride), MQTT, IR, Hue,
// Alexa, ESP-NOW. They come back with the decoration's own settings when it is unlocked (it restarts).
//
// Sync between the owner's own decorations (owner decision: in a locked decoration only between mine): WLED's
// sync has no signature, so a locked decoration sends its own messages, signed with a key the relay gives to the
// owner's decorations only, to the addresses the relay listed – and believes only such messages from those
// addresses. The user's sync switches (WLED udpn send/receive) still decide whether it sends and listens.
//
// Limits, said plainly: the home network carries plain HTTP, so someone who can read the owner's Wi-Fi traffic
// and use the same IP address could ride a live session; the key itself never travels over the home network.
#include "perkuno_lock.h"
#include "mbedtls/sha256.h"

#ifdef PERKUNO_REMOTE

namespace PerkunoLock {
namespace {

constexpr char LOCK_FILE[] = "/perkuno.lock.wsec.json";
constexpr uint16_t SYNC_PORT = 21330;
constexpr unsigned long SESSION_IDLE_MS = 30UL * 60 * 1000;
constexpr unsigned long NONCE_MS = 60UL * 1000;
constexpr uint8_t MAX_SESSIONS = 8, MAX_NONCES = 4, MAX_PEERS = 8;

bool isLocked = false;
char lockKey[48] = "";
char groupKey[48] = "";
IPAddress peers[MAX_PEERS];
uint8_t nPeers = 0;
struct Peer { uint32_t sid = 0, ctr = 0; } seen[MAX_PEERS];
WiFiUDP syncUdp;
bool syncOpen = false;
uint32_t syncSid = 0, syncCtr = 0;
unsigned long syncAt = 0;     // 0 = no sync message pending
unsigned long rebootAt = 0;   // after unlocking

struct Session { char s[33]; uint32_t ip; unsigned long last; };
struct Nonce { char n[25]; unsigned long exp; };
Session sessions[MAX_SESSIONS];
Nonce nonces[MAX_NONCES];
uint8_t failures = 0;
unsigned long failWindow = 0;
portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;  // sessions/nonces: web server task and main loop

void randomText(char *out, size_t bytes) {  // base64url of `bytes` random bytes, NUL-terminated
  static const char A[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  uint8_t r[33];
  esp_fill_random(r, bytes);
  size_t o = 0;
  for (size_t i = 0; i < bytes; i += 3) {
    const uint32_t v = (r[i] << 16) | ((i + 1 < bytes ? r[i + 1] : 0) << 8) | (i + 2 < bytes ? r[i + 2] : 0);
    out[o++] = A[(v >> 18) & 63];
    out[o++] = A[(v >> 12) & 63];
    if (i + 1 < bytes) out[o++] = A[(v >> 6) & 63];
    if (i + 2 < bytes) out[o++] = A[v & 63];
  }
  out[o] = 0;
}

// HMAC-SHA256 (RFC 2104) → 64 hex characters.
void hmacHex(const char *key, const char *msg, size_t msgLen, char *hex) {
  uint8_t k[64] = {0}, pad[64], inner[32], outer[32];
  const size_t kl = strlen(key);
  if (kl > 64) mbedtls_sha256_ret(reinterpret_cast<const uint8_t *>(key), kl, k, 0);
  else memcpy(k, key, kl);
  mbedtls_sha256_context c;
  for (int i = 0; i < 64; i++) pad[i] = k[i] ^ 0x36;
  mbedtls_sha256_init(&c);
  mbedtls_sha256_starts_ret(&c, 0);
  mbedtls_sha256_update_ret(&c, pad, 64);
  mbedtls_sha256_update_ret(&c, reinterpret_cast<const uint8_t *>(msg), msgLen);
  mbedtls_sha256_finish_ret(&c, inner);
  for (int i = 0; i < 64; i++) pad[i] = k[i] ^ 0x5c;
  mbedtls_sha256_starts_ret(&c, 0);
  mbedtls_sha256_update_ret(&c, pad, 64);
  mbedtls_sha256_update_ret(&c, inner, 32);
  mbedtls_sha256_finish_ret(&c, outer);
  mbedtls_sha256_free(&c);
  for (int i = 0; i < 32; i++) sprintf(hex + i * 2, "%02x", outer[i]);
}

bool sameText(const char *a, const char *b) {  // constant time for equal lengths
  const size_t n = strlen(a);
  if (n != strlen(b)) return false;
  uint8_t d = 0;
  for (size_t i = 0; i < n; i++) d |= a[i] ^ b[i];
  return d == 0;
}

void save() {
  if (!isLocked) { WLED_FS.remove(LOCK_FILE); return; }
  File f = WLED_FS.open(LOCK_FILE, "w");
  if (f) { f.printf_P(PSTR("{\"k\":\"%s\"}"), lockKey); f.close(); }
}

void load() {
  File f = WLED_FS.open(LOCK_FILE, "r");
  if (!f) return;
  StaticJsonDocument<128> d;
  if (!deserializeJson(d, f)) strlcpy(lockKey, d["k"] | "", sizeof(lockKey));
  f.close();
  isLocked = strlen(lockKey) >= 32;
}

void dropSessions() {
  portENTER_CRITICAL(&mux);
  for (auto &s : sessions) s.s[0] = 0;
  for (auto &n : nonces) n.n[0] = 0;
  portEXIT_CRITICAL(&mux);
  ws.closeAll(1008);  // phones on the live socket must sign in again
}

bool authorized(AsyncWebServerRequest *r) {
  if (!r->hasParam(F("ps"))) return false;
  const String &v = r->getParam(F("ps"))->value();
  const uint32_t ip = r->client()->remoteIP();
  const unsigned long now = millis();
  bool ok = false;
  portENTER_CRITICAL(&mux);
  for (auto &s : sessions) {
    if (!s.s[0]) continue;
    if (now - s.last > SESSION_IDLE_MS) { s.s[0] = 0; continue; }
    if (s.ip == ip && sameText(s.s, v.c_str())) { s.last = now; ok = true; break; }
  }
  portEXIT_CRITICAL(&mux);
  return ok;
}

void sendLockedInfo(AsyncWebServerRequest *r) {
  // Enough for the app to know which decoration answered (its MAC) and that it must sign in; nothing else.
  char b[200];
  snprintf_P(b, sizeof(b), PSTR("{\"locked\":true,\"mac\":\"%s\",\"name\":\"\",\"perkuno\":{\"fw\":\"%s\",\"lock\":{\"on\":true}}}"),
             escapedMac.c_str(), perkunoFwVersion);
  r->send(200, F("application/json"), b);
}

class Gate : public AsyncWebHandler {
 public:
  bool canHandle(AsyncWebServerRequest *r) override {
    if (!isLocked) return false;
    const String &u = r->url();
    if (u == F("/perkuno/nonce") || u == F("/perkuno/login")) return false;
    if (u == F("/") && (r->method() == HTTP_GET || r->method() == HTTP_HEAD)) return false;
    return !authorized(r);
  }
  void handleRequest(AsyncWebServerRequest *r) override {
    if (r->url() == F("/json/info") && r->method() == HTTP_GET) return sendLockedInfo(r);
    r->send(401, F("application/json"), F("{\"error\":\"locked\"}"));
  }
};

void onNonce(AsyncWebServerRequest *r) {
  if (!isLocked) return r->send(404, F("application/json"), F("{\"locked\":false}"));
  Nonce fresh;
  randomText(fresh.n, 18);
  fresh.exp = millis() + NONCE_MS;
  portENTER_CRITICAL(&mux);
  Nonce *slot = &nonces[0];
  for (auto &n : nonces) if (!n.n[0] || (long)(millis() - n.exp) >= 0) { slot = &n; break; }
  *slot = fresh;  // the oldest slot is reused when all are taken
  portEXIT_CRITICAL(&mux);
  char b[48];
  snprintf_P(b, sizeof(b), PSTR("{\"n\":\"%s\"}"), fresh.n);
  r->send(200, F("application/json"), b);
}

void onLogin(AsyncWebServerRequest *r) {
  if (!isLocked) return r->send(404, F("application/json"), F("{\"locked\":false}"));
  const unsigned long now = millis();
  if (now - failWindow > 60000) { failWindow = now; failures = 0; }
  if (failures >= 20) return r->send(429, F("application/json"), F("{\"error\":\"slow down\"}"));
  if (!r->hasParam(F("n")) || !r->hasParam(F("p"))) return r->send(400, F("application/json"), F("{\"error\":\"bad request\"}"));
  const String n = r->getParam(F("n"))->value();
  const String p = r->getParam(F("p"))->value();
  bool known = false;
  portENTER_CRITICAL(&mux);
  for (auto &x : nonces) {
    if (x.n[0] && (long)(now - x.exp) < 0 && sameText(x.n, n.c_str())) { known = true; x.n[0] = 0; break; }  // single use
  }
  portEXIT_CRITICAL(&mux);
  char want[65];
  String msg = F("perkuno-login:");
  msg += n;
  hmacHex(lockKey, msg.c_str(), msg.length(), want);
  if (!known || !sameText(want, p.c_str())) {
    failures++;
    return r->send(403, F("application/json"), F("{\"error\":\"denied\"}"));
  }
  Session fresh;
  randomText(fresh.s, 24);
  fresh.ip = r->client()->remoteIP();
  fresh.last = now;
  portENTER_CRITICAL(&mux);
  Session *slot = &sessions[0];
  for (auto &s : sessions) {
    if (!s.s[0] || now - s.last > SESSION_IDLE_MS) { slot = &s; break; }
    if (s.last < slot->last) slot = &s;  // all taken: the least recently used one goes
  }
  *slot = fresh;
  portEXIT_CRITICAL(&mux);
  char b[80];
  snprintf_P(b, sizeof(b), PSTR("{\"s\":\"%s\",\"ttl\":%lu}"), fresh.s, SESSION_IDLE_MS / 1000);
  r->send(200, F("application/json"), b);
}

// While locked, WLED's other ways in stay closed (they are re-opened by WLED on every reconnect).
void closeOtherWays() {
  if (udpConnected) { notifierUdp.stop(); udpConnected = false; }
  if (udp2Connected) { notifier2Udp.stop(); udp2Connected = false; }
  if (udpRgbConnected) { rgbUdp.stop(); udpRgbConnected = false; }
  realtimeOverride = REALTIME_OVERRIDE_ALWAYS;  // E1.31, Art-Net, DDP and UDP realtime no longer reach the LEDs
  if (realtimeMode) exitRealtime();
#ifndef WLED_DISABLE_ALEXA
  alexaEnabled = false;
#endif
#ifndef WLED_DISABLE_MQTT
  if (mqttEnabled) { mqttEnabled = false; if (mqtt) mqtt->disconnect(true); }
#endif
#ifndef WLED_DISABLE_HUESYNC
  huePollingEnabled = false;
#endif
#ifndef WLED_DISABLE_INFRARED
  irEnabled = 0;
#endif
#ifndef WLED_DISABLE_ESPNOW
  useESPNowSync = false;
  linked_remotes.clear();
#endif
}

int peerIndex(IPAddress ip) {
  for (uint8_t i = 0; i < nPeers; i++) if (peers[i] == ip) return i;
  return -1;
}

void sendSync() {
  if (!syncOpen || !nPeers || !requestJSONBufferLock(JSON_LOCK_REMOTE)) return;
  JsonObject root = pDoc->to<JsonObject>();
  root["v"] = 1;
  root[F("sid")] = syncSid;
  root["c"] = ++syncCtr;
  JsonObject s = root.createNestedObject("s");
  serializeState(s, true, true, false);  // like a preset, without segment bounds (the decorations differ in length)
  s[F("tb")] = strip.now;                // effects in step
  const size_t len = measureJson(*pDoc);
  char *buf = static_cast<char *>(malloc(len + 66));
  if (buf) {
    serializeJson(*pDoc, buf, len + 1);
    buf[len] = '\n';
    hmacHex(groupKey, buf, len, buf + len + 1);
    for (uint8_t i = 0; i < nPeers; i++) {
      if (syncUdp.beginPacket(peers[i], SYNC_PORT)) { syncUdp.write(reinterpret_cast<uint8_t *>(buf), len + 65); syncUdp.endPacket(); }
    }
    free(buf);
  }
  releaseJSONBufferLock();
}

void readSync() {
  for (int k = 0; k < 4; k++) {
    const int size = syncUdp.parsePacket();
    if (size <= 0) return;
    static char buf[1500];
    const int n = syncUdp.read(reinterpret_cast<uint8_t *>(buf), min(size, (int)sizeof(buf) - 1));
    const int who = peerIndex(syncUdp.remoteIP());
    if (who < 0 || n < 70 || !receiveGroups) continue;  // not one of the owner's decorations, or listening is off
    buf[n] = 0;
    char *nl = strrchr(buf, '\n');
    if (!nl || strlen(nl + 1) != 64) continue;
    *nl = 0;
    char want[65];
    hmacHex(groupKey, buf, nl - buf, want);
    if (!sameText(want, nl + 1)) continue;
    if (!requestJSONBufferLock(JSON_LOCK_REMOTE)) return;
    if (!deserializeJson(*pDoc, buf, nl - buf)) {
      JsonObject root = pDoc->as<JsonObject>();
      const uint32_t sid = root[F("sid")] | 0, c = root["c"] | 0;
      // a recorded message played back again is refused (same sender run, counter not newer)
      if ((root["v"] | 0) == 1 && !(sid == seen[who].sid && c <= seen[who].ctr)) {
        seen[who].sid = sid;
        seen[who].ctr = c;
        JsonObject s = root["s"];
        if (!s.isNull()) deserializeState(s, CALL_MODE_NOTIFICATION);
      }
    }
    releaseJSONBufferLock();
  }
}

}  // namespace

void setup() {
  load();
  syncSid = esp_random() | 1;
  server.addHandler(new Gate());
  server.on(F("/perkuno/nonce"), HTTP_GET, onNonce);
  server.on(F("/perkuno/login"), HTTP_GET, onLogin);
}

bool locked() { return isLocked; }

const char *enable() {
  randomText(lockKey, 32);
  isLocked = true;
  save();
  dropSessions();
  return lockKey;
}

void disable() {
  isLocked = false;
  lockKey[0] = 0;
  save();
  dropSessions();
  rebootAt = (millis() + 1500) | 1;  // after the answer reached the relay: back to the decoration's own settings
}

const char *rotate() {
  if (!isLocked) return "";
  randomText(lockKey, 32);
  save();
  dropSessions();
  return lockKey;
}

void setPeers(JsonArray ips, const char *gk) {
  nPeers = 0;
  for (JsonVariant v : ips) {
    IPAddress ip;
    if (nPeers < MAX_PEERS && ip.fromString(v.as<const char *>())) { peers[nPeers] = ip; seen[nPeers] = Peer(); nPeers++; }
  }
  strlcpy(groupKey, gk ? gk : "", sizeof(groupKey));
}

void onStateChange(uint8_t mode) {
  if (!isLocked || !syncOpen || !sendNotifications) return;
  if (mode == CALL_MODE_NOTIFICATION || mode == CALL_MODE_INIT || mode == CALL_MODE_NO_NOTIFY) return;  // no echo
  if (!syncAt) syncAt = (millis() + 150) | 1;
}

void loop() {
  if (rebootAt && (long)(millis() - rebootAt) >= 0) { rebootAt = 0; doReboot = true; }
  const bool wantSync = isLocked && nPeers && strlen(groupKey) >= 32 && WLED_CONNECTED;
  if (wantSync && !syncOpen) syncOpen = syncUdp.begin(SYNC_PORT);
  else if (!wantSync && syncOpen) { syncUdp.stop(); syncOpen = false; }
  if (!isLocked) return;
  closeOtherWays();
  if (syncOpen) readSync();
  if (syncAt && (long)(millis() - syncAt) >= 0) { syncAt = 0; sendSync(); }
}

void addInfo(JsonObject perkuno) {
  JsonObject l = perkuno.createNestedObject(F("lock"));
  l["on"] = isLocked;
  l[F("peers")] = nPeers;
  l[F("sync")] = syncOpen;
}

}  // namespace PerkunoLock

#endif  // PERKUNO_REMOTE
