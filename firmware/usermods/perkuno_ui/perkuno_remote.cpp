// Remote control through the Perkuno relay. Protocol and security model: relay/server.mjs.
//
// Threads: the socket task only moves complete frames between the connection and two queues. WLED's
// state, JSON buffer and file system are not thread safe, so every request is executed in loop() on
// WLED's main task.
//
// Identity: a random 256-bit key generated on the decoration. It is kept in /perkuno.wsec.json – WLED
// serves neither names containing "sec" (file.cpp handleFileRead) nor "wsec.json" through /edit
// (wled_server.cpp) – and NOT in cfg.json, which /json/cfg returns to anyone on the home network.
// A factory reset formats the file system, so the key is gone and every paired phone loses access.

// Transport: WLED 16.0.1's ESP32 framework (Tasmota Arduino core 2.0.18) has TLS compiled out of mbedTLS
// (CONFIG_MBEDTLS_TLS_DISABLED), so TLS comes from the BearSSL-based ESP_SSLClient library (MIT), a dependency of
// this usermod, with a small WebSocket client on top. All socket work happens in one own task, so a slow or
// unreachable relay never stalls the LEDs.
#include "perkuno_remote.h"
#include "perkuno_remote_ca.h"
#include "perkuno_lock.h"
#include "perkuno_boot.h"
#include <WiFiClient.h>
// WLED's common build flags carry -DBEARSSL_SSL_BASIC (meant for ESP8266): RSA-only cipher suites without
// elliptic curves. Today's servers and certificates need ECDHE/ECDSA, so the full set is used here.
#undef BEARSSL_SSL_BASIC
#include <ESP_SSLClient.h>
#include "mbedtls/sha256.h"
#include <Update.h>

#ifndef PERKUNO_RELAY_HOST
#define PERKUNO_RELAY_HOST "lights.perkuno.eu"
#endif
#ifndef PERKUNO_RELAY_PATH
#define PERKUNO_RELAY_PATH "/dev"
#endif
#ifndef PERKUNO_RELAY_LINK
#define PERKUNO_RELAY_LINK "https://" PERKUNO_RELAY_HOST "/"   // the pairing link is this + "#p=<code>"
#endif
#ifndef PERKUNO_REMOTE_DEFAULT
#define PERKUNO_REMOTE_DEFAULT false   // owner decision: off until the user switches it on
#endif

namespace PerkunoRemote {
namespace {

constexpr char KEY_FILE[] = "/perkuno.wsec.json";
constexpr size_t MAX_TEXT = 16 * 1024;     // largest JSON frame accepted from the relay
constexpr size_t MAX_BIN = 4096;           // largest firmware chunk
constexpr size_t MAX_FILE = 48 * 1024;     // largest file returned (presets.json)
constexpr unsigned long OTA_IDLE_MS = 30000;

constexpr uint32_t MIN_VALID_TIME = 1766000000;  // 2025-12; an older clock is treated as not set

enum : uint8_t { EV_TEXT, EV_BIN, EV_UP, EV_DOWN };
struct Msg { uint8_t type; size_t len; char *data; };

bool on = PERKUNO_REMOTE_DEFAULT;
char key[48] = "";
QueueHandle_t rx = nullptr;          // socket task → main loop
QueueHandle_t tx = nullptr;          // main loop → socket task (text frames, buffers owned by the queue)
volatile bool wantRun = false;       // main loop: the connection should be up
volatile bool wantReconnect = false; // main loop: drop the connection and start again (new key)
volatile bool taskAlive = false;
volatile uint32_t wledTime = 0;      // WLED's clock when it is set, sampled on the main loop
// Why the last connection attempt failed, shown on the home network (/json/info → perkuno.remote.err).
enum : uint8_t { LINK_ERR_NONE, LINK_ERR_TIME, LINK_ERR_TLS, LINK_ERR_WS, LINK_ERR_LOST, LINK_ERR_DNS, LINK_ERR_TCP };
volatile uint8_t lastErr = LINK_ERR_NONE;
volatile int lastTlsErr = 0;         // BearSSL error code of the last failed handshake
// Why an established connection ended (support information): reason, detail, BearSSL error at that moment.
enum : uint8_t { DROP_NONE, DROP_HEADER, DROP_FRAME, DROP_MEMORY, DROP_PAYLOAD, DROP_SEND, DROP_CLOSED, DROP_SILENT, DROP_BY_RELAY };
volatile uint8_t dropWhy = DROP_NONE;
volatile uint32_t dropDetail = 0;
volatile uint32_t framesIn = 0;      // frames read on the current connection
volatile int dropTls = 0;
char lastDrop[56] = "";             // "reason:detail:tls error:tcp open:seconds up:frames read", written by the socket task
bool linkUp = false;         // WebSocket connected
bool helloOk = false;        // relay accepted the key
int phones = 0;
char pairCode[40] = "";
unsigned long pairUntil = 0;
bool wantPair = false;
bool wantUnlink = false;    // set from the web server task, done in loop()
unsigned long pushAt = 0;    // 0 = no push pending
unsigned long lastPush = 0;
bool inRemote = false;

struct {
  bool active = false;
  uint32_t id = 0;
  size_t size = 0, got = 0;
  char sha[65] = "";
  mbedtls_sha256_context ctx;
  bool releaseSeen = false;
  char tail[40] = "";        // end of the previous chunk, for a release name split across chunks
  size_t tailLen = 0;
  unsigned long last = 0;
} ota;

void post(uint8_t type, char *data = nullptr, size_t len = 0) {
  Msg *m = new (std::nothrow) Msg{type, len, data};
  // A full queue blocks the socket task, which slows the sender down (TCP back-pressure) – wanted during a firmware upload.
  if (!m || !rx || xQueueSend(rx, &m, pdMS_TO_TICKS(15000)) != pdTRUE) { free(data); delete m; }
}

// ── socket task ──────────────────────────────────────────────────────────────────────────────────────
// The TCP connection under TLS, correcting two things in the library (ESP_SSLClient 3.1.4) without changing it:
//  - its waiting loop (mRunUntil) spins without a pause; during a stalled handshake that keeps the idle task of the core
//    from running, and the task watchdog (10 s) restarts the decoration;
//  - after every write it calls flush(), which in the Arduino core throws away what has just ARRIVED. A record lost that
//    way breaks the encrypted stream, so the connection dropped when commands came in while an answer was going out.
class RelayTcp : public WiFiClient {
 public:
  int available() override {
    const int n = WiFiClient::available();
    if (n <= 0) vTaskDelay(1);
    return n;
  }
  void flush() override {}
};
RelayTcp *tcp = nullptr;
ESP_SSLClient *ssl = nullptr;

constexpr uint32_t SILENT_MS = 45000;      // the relay pings every 30 s and answers our own pings; silence means a dead link
constexpr uint32_t MAX_WAIT_MS = 30000;    // longest pause between attempts while the relay cannot be reached
uint32_t relayTime = 0;                    // clock learned from the relay's Date header…
uint32_t relayTimeAt = 0;                  // …at this millis()

bool keepGoing() { return wantRun && !wantReconnect; }

bool readN(uint8_t *b, size_t n, uint32_t ms) {
  size_t got = 0;
  uint32_t t0 = millis();
  while (got < n) {
    if (!keepGoing()) return false;
    const int a = ssl->available();
    if (a > 0) {
      const int r = ssl->read(b + got, min((size_t)a, n - got));
      if (r > 0) { got += r; t0 = millis(); continue; }
    }
    if (!ssl->connected() || millis() - t0 > ms) return false;
    vTaskDelay(pdMS_TO_TICKS(2));
  }
  return true;
}

bool writeAll(const uint8_t *b, size_t n) {
  for (size_t o = 0; o < n;) {
    const size_t w = ssl->write(b + o, min(n - o, (size_t)1024));
    if (!w) return false;
    o += w;
  }
  return true;
}

// Hands what was written to the network. Not ssl->flush(): that one waits for incoming data, which stalls an
// idle connection until its timeout and loses track of the incoming stream when data is arriving.
void pushOut() { ssl->availableForWrite(); }

// One WebSocket frame, client → server (always masked, RFC 6455). The payload is masked in place.
bool wsSend(uint8_t op, uint8_t *p, size_t n) {
  uint8_t h[14];
  size_t k = 0;
  h[k++] = 0x80 | op;
  if (n < 126) h[k++] = 0x80 | n;
  else if (n < 65536) { h[k++] = 0x80 | 126; h[k++] = n >> 8; h[k++] = n & 255; }
  else { h[k++] = 0x80 | 127; for (int sh = 56; sh >= 0; sh -= 8) h[k++] = sh > 24 ? 0 : (n >> sh) & 255; }
  uint8_t mask[4];
  esp_fill_random(mask, 4);
  memcpy(h + k, mask, 4);
  k += 4;
  for (size_t x = 0; x < n; x++) p[x] ^= mask[x & 3];
  const bool ok = writeAll(h, k) && (!n || writeAll(p, n));
  pushOut();
  return ok;
}

// Days since 1970-01-01 for a civil date.
uint32_t daysFromCivil(int y, unsigned m, unsigned d) {
  y -= m <= 2;
  const int era = y / 400;
  const unsigned yoe = y - era * 400;
  const unsigned doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
  return era * 146097 + (yoe * 365 + yoe / 4 - yoe / 100 + doy) - 719468;
}

// Certificate dates can only be checked with a clock, and a decoration has none unless NTP is on. The time is
// then read from the "Date" header of a plain HTTP answer of the relay host. Someone who controls the network
// could only make the clock wrong, i.e. get an expired certificate of the same host accepted or the connection
// refused; chain and host name are still verified.
uint32_t httpDate() {
  static const char MONTHS[] = "janfebmaraprmayjunjulaugsepoctnovdec";
  IPAddress ip;
  if (!WiFi.hostByName(PERKUNO_RELAY_HOST, ip)) { lastErr = LINK_ERR_DNS; return 0; }
  WiFiClient c;
  if (!c.connect(ip, 80, 8000)) { lastErr = LINK_ERR_TCP; return 0; }
  c.print(F("HEAD / HTTP/1.1\r\nHost: " PERKUNO_RELAY_HOST "\r\nConnection: close\r\n\r\n"));
  uint32_t out = 0;
  char line[160];
  size_t n = 0;
  const uint32_t t0 = millis();
  while (millis() - t0 < 8000 && !out && keepGoing()) {
    const int ch = c.read();
    if (ch < 0) { vTaskDelay(pdMS_TO_TICKS(5)); continue; }
    if (ch != '\n') { if (n < sizeof(line) - 1) line[n++] = tolower(ch); continue; }
    line[n] = 0;
    if (n < 2) break;  // empty line: end of headers
    n = 0;
    // "date: sat, 19 dec 2026 12:34:56 gmt"
    const char *comma = strchr(line, ',');
    if (strncmp(line, "date:", 5) || !comma) continue;
    int d, y, hh, mm, ss;
    char mon[4] = "";
    if (sscanf(comma + 1, "%d %3s %d %d:%d:%d", &d, mon, &y, &hh, &mm, &ss) != 6) continue;
    const char *p = strstr(MONTHS, mon);
    if (p) out = daysFromCivil(y, (p - MONTHS) / 3 + 1, d) * 86400UL + hh * 3600UL + mm * 60UL + ss;
  }
  c.stop();
  if (out > MIN_VALID_TIME) return out;
  lastErr = LINK_ERR_TIME;
  return 0;
}

bool wsConnect() {
  uint32_t now = wledTime;
  PerkunoBoot::stage(PerkunoBoot::CLOCK);
  if (now < MIN_VALID_TIME) {
    // asked once a day, not on every reconnect: it is one more request that can stall on a bad line
    if (!relayTime || millis() - relayTimeAt > 86400000UL) {
      relayTime = httpDate();
      relayTimeAt = millis();
    }
    now = relayTime ? relayTime + (millis() - relayTimeAt) / 1000 : 0;
  }
  if (!keepGoing()) return false;
  if (!now) return false;  // httpDate() recorded why
  ssl->setX509Time(now);
  // TCP + TLS: chain to our roots, host name, dates. Nothing is ever sent over a connection that is not encrypted.
  PerkunoBoot::stage(PerkunoBoot::TLS);
  if (!ssl->connect(PERKUNO_RELAY_HOST, 443) || !ssl->isSecure()) {
    char msg[8];
    lastTlsErr = ssl->getLastSSLError(msg, sizeof(msg));
    lastErr = LINK_ERR_TLS;
    relayTime = 0;  // in case the clock was the reason
    return false;
  }
  PerkunoBoot::stage(PerkunoBoot::UPGRADE);
  lastErr = LINK_ERR_WS;  // until the relay answers the upgrade
  uint8_t r[16];
  char wsKey[25];
  esp_fill_random(r, sizeof(r));
  static const char A[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  for (int i = 0, o = 0; i < 16; i += 3) {
    const uint32_t v = (r[i] << 16) | ((i + 1 < 16 ? r[i + 1] : 0) << 8) | (i + 2 < 16 ? r[i + 2] : 0);
    wsKey[o++] = A[(v >> 18) & 63];
    wsKey[o++] = A[(v >> 12) & 63];
    wsKey[o++] = i + 1 < 16 ? A[(v >> 6) & 63] : '=';
    wsKey[o++] = i + 2 < 16 ? A[v & 63] : '=';
    wsKey[o] = 0;
  }
  char req[256];
  const int n = snprintf_P(req, sizeof(req), PSTR("GET " PERKUNO_RELAY_PATH " HTTP/1.1\r\nHost: " PERKUNO_RELAY_HOST "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                                                  "Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n"), wsKey);
  if (!writeAll(reinterpret_cast<uint8_t *>(req), n)) return false;
  pushOut();
  // Read the answer byte by byte up to the empty line, so no frame data is swallowed. Only the status line is
  // kept: a proxy in front of the relay adds headers of any length.
  char status[13] = "";
  size_t len = 0;
  uint32_t tail = 0;  // last four bytes
  for (;;) {
    uint8_t ch;
    if (len >= 8192 || !readN(&ch, 1, 10000)) return false;
    if (len < sizeof(status) - 1) status[len] = ch;
    len++;
    tail = (tail << 8) | ch;
    if (len >= 4 && tail == 0x0D0A0D0A) break;
  }
  if (strncmp(status, "HTTP/1.1 101", 12)) return false;
  lastErr = LINK_ERR_NONE;
  return true;
}

// Reads one frame; false = connection is no longer usable.
bool wsRead() {
  uint8_t h[2];
  if (!readN(h, 2, 15000)) { dropWhy = DROP_HEADER; return false; }
  const uint8_t op = h[0] & 0x0F;
  uint64_t n = h[1] & 0x7F;
  if (h[1] & 0x80) { dropWhy = DROP_FRAME; dropDetail = (h[0] << 8) | h[1]; return false; }  // a server must not mask
  if (n == 126) { uint8_t e[2]; if (!readN(e, 2, 15000)) { dropWhy = DROP_HEADER; return false; } n = (e[0] << 8) | e[1]; }
  else if (n == 127) { uint8_t e[8]; if (!readN(e, 8, 15000)) { dropWhy = DROP_HEADER; return false; } n = 0; for (int i = 0; i < 8; i++) n = (n << 8) | e[i]; }
  const size_t max = op == 0x02 ? MAX_BIN : op == 0x01 ? MAX_TEXT : 125;
  if (!(h[0] & 0x80) || n > max || op == 0x00) {  // fragmented or oversized: not part of the protocol
    dropWhy = DROP_FRAME;
    dropDetail = (h[0] << 24) | (h[1] << 16) | (uint32_t)min(n, (uint64_t)0xFFFF);
    return false;
  }
  char *buf = static_cast<char *>(malloc((size_t)n + 1));
  if (!buf) { dropWhy = DROP_MEMORY; dropDetail = n; return false; }
  if (n && !readN(reinterpret_cast<uint8_t *>(buf), n, 15000)) { free(buf); dropWhy = DROP_PAYLOAD; dropDetail = n; return false; }
  buf[n] = 0;
  framesIn++;
  if (op == 0x01) { post(EV_TEXT, buf, n); return true; }
  if (op == 0x02) { post(EV_BIN, buf, n); return true; }
  bool ok = true;
  if (op == 0x08) { ok = false; dropWhy = DROP_BY_RELAY; dropDetail = n >= 2 ? ((uint8_t)buf[0] << 8) | (uint8_t)buf[1] : 0; }  // close + code
  else if (op == 0x09 && !wsSend(0x0A, reinterpret_cast<uint8_t *>(buf), n)) { ok = false; dropWhy = DROP_SEND; }  // ping → pong
  free(buf);
  return ok;
}

void socketTask(void *) {
  if (!tcp) tcp = new RelayTcp();
  if (!ssl) {
    ssl = new ESP_SSLClient();
    ssl->setClient(tcp, true);  // true = TLS; the library's default is a plain connection
    ssl->setCACert(PERKUNO_RELAY_CA);
    ssl->setBufferSizes(16384, 1024);  // 16 KB in: the relay may not negotiate smaller TLS records
    ssl->setTimeout(15);           // SECONDS in this class (milliseconds in the one below it); 15000 meant four hours
    ssl->setHandshakeTimeout(20);  // seconds
  }
  uint32_t wait = 2000;
  while (wantRun) {
    wantReconnect = false;
    if (wsConnect()) {
      wait = 2000;
      PerkunoBoot::stage(PerkunoBoot::ONLINE);
      post(EV_UP);
      uint32_t lastRx = millis(), lastPing = millis();
      const uint32_t upSince = millis();
      framesIn = 0;
      dropWhy = DROP_CLOSED;  // unless a more exact reason is recorded below
      while (keepGoing() && ssl->connected()) {
        dropWhy = DROP_CLOSED;
        bool busy = false;
        if (ssl->available() > 0) {
          if (!wsRead()) break;
          lastRx = millis();
          busy = true;
        }
        Msg *m;
        if (xQueueReceive(tx, &m, 0) == pdTRUE) {
          const bool ok = wsSend(0x01, reinterpret_cast<uint8_t *>(m->data), m->len);
          free(m->data);
          delete m;
          if (!ok) { dropWhy = DROP_SEND; break; }
          busy = true;
        }
        const uint32_t now = millis();
        // Only on a quiet line: it keeps the path alive, and nothing is written into the middle of a firmware upload.
        if (now - lastPing > 20000 && now - lastRx > 20000) { lastPing = now; if (!wsSend(0x09, nullptr, 0)) { dropWhy = DROP_SEND; break; } }
        if (now - lastRx > SILENT_MS) { dropWhy = DROP_SILENT; break; }
        if (!busy) vTaskDelay(pdMS_TO_TICKS(5));
      }
      if (keepGoing()) {
        char msg[8];
        dropTls = ssl->getLastSSLError(msg, sizeof(msg));
        snprintf_P(lastDrop, sizeof(lastDrop), PSTR("%u:%x:%d:%d:%u:%u"), dropWhy, dropDetail, dropTls, tcp->connected(), (millis() - upSince) / 1000, framesIn);
        lastErr = LINK_ERR_LOST;
      } else {  // closed on purpose
        dropWhy = DROP_NONE;
        snprintf_P(lastDrop, sizeof(lastDrop), PSTR("0:run%d:re%d:%u"), wantRun, wantReconnect, (millis() - upSince) / 1000);
      }
      post(EV_DOWN);
    }
    PerkunoBoot::stage(PerkunoBoot::CLOSING);
    ssl->stop();
    PerkunoBoot::stage(PerkunoBoot::IDLE);
    Msg *m;  // frames queued for a connection that is gone
    while (xQueueReceive(tx, &m, 0) == pdTRUE) { free(m->data); delete m; }
    for (uint32_t t = 0; t < wait && keepGoing(); t += 100) vTaskDelay(pdMS_TO_TICKS(100));
    if (!wantReconnect) wait = min(wait * 2, MAX_WAIT_MS);  // back off while the relay is unreachable
  }
  taskAlive = false;
  vTaskDelete(nullptr);
}

// Hands a malloc'ed text frame to the socket task (which frees it).
bool sendOwned(char *buf, size_t len) {
  if (!buf) return false;
  Msg *m = linkUp && tx ? new (std::nothrow) Msg{EV_TEXT, len, buf} : nullptr;
  if (!m || xQueueSend(tx, &m, 0) != pdTRUE) { free(buf); delete m; return false; }
  return true;
}

// Sends the JSON buffer (caller holds the lock).
bool sendDoc() {
  const size_t len = measureJson(*pDoc);
  char *buf = static_cast<char *>(malloc(len + 1));
  if (!buf) return false;
  serializeJson(*pDoc, buf, len + 1);
  return sendOwned(buf, len);
}

void sendSimple(const char *t) {
  char *b = static_cast<char *>(malloc(40));
  if (b) sendOwned(b, snprintf_P(b, 40, PSTR("{\"t\":\"%s\"}"), t));
}

void reply(uint32_t i, int status, const char *bodyJson = "null") {
  const size_t n = strlen(bodyJson) + 48;
  char *b = static_cast<char *>(malloc(n));
  if (!b) return;
  sendOwned(b, snprintf_P(b, n, PSTR("{\"t\":\"res\",\"i\":%u,\"s\":%d,\"b\":%s}"), i, status, bodyJson));
}

void newKey() {
  static const char A[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  uint8_t r[32];
  esp_fill_random(r, sizeof(r));  // hardware RNG; true random while Wi-Fi is running
  size_t o = 0;
  for (size_t i = 0; i < sizeof(r); i += 3) {
    const uint32_t v = (r[i] << 16) | ((i + 1 < sizeof(r) ? r[i + 1] : 0) << 8) | (i + 2 < sizeof(r) ? r[i + 2] : 0);
    key[o++] = A[(v >> 18) & 63];
    key[o++] = A[(v >> 12) & 63];
    if (i + 1 < sizeof(r)) key[o++] = A[(v >> 6) & 63];
    if (i + 2 < sizeof(r)) key[o++] = A[v & 63];
  }
  key[o] = 0;
  File f = WLED_FS.open(KEY_FILE, "w");
  if (f) { f.printf_P(PSTR("{\"key\":\"%s\"}"), key); f.close(); }
}

void loadKey() {
  if (key[0]) return;
  File f = WLED_FS.open(KEY_FILE, "r");
  if (f) {
    StaticJsonDocument<128> d;
    if (!deserializeJson(d, f)) strlcpy(key, d["key"] | "", sizeof(key));
    f.close();
  }
  if (strlen(key) < 32) newKey();
}

void stop() {
  wantRun = false;  // the socket task closes the connection and ends by itself
  linkUp = helloOk = false;
  pairCode[0] = 0;
}

void start() {
  if (taskAlive) return;  // still closing the previous connection
  loadKey();
  if (!rx) rx = xQueueCreate(8, sizeof(Msg *));
  if (!tx) tx = xQueueCreate(8, sizeof(Msg *));
  if (!rx || !tx) return;
  wantRun = taskAlive = true;
  // 12 KB stack: the BearSSL handshake (elliptic curve maths) runs on this task.
  if (xTaskCreate(socketTask, "perkuno_remote", 12288, nullptr, 1, nullptr) != pdPASS) wantRun = taskAlive = false;
}

void otaFail(const char *why) {
  if (!ota.active) return;
  ota.active = false;
  mbedtls_sha256_free(&ota.ctx);
  Update.abort();
  strip.resume();
  UsermodManager::onUpdateBegin(false);
  char b[96];
  snprintf_P(b, sizeof(b), PSTR("{\"error\":\"%s\"}"), why);
  reply(ota.id, 500, b);
}

void otaBegin(uint32_t i, size_t size, const char *sha) {
  if (ota.active || Update.isRunning()) return reply(i, 503, "{\"error\":\"busy\"}");
  if (size < 100000 || strlen(sha) != 64) return reply(i, 400, "{\"error\":\"bad request\"}");
  // Same preparation as WLED's own /update (ota_update.cpp beginOTA), without resetting the segments.
  UsermodManager::onUpdateBegin(true);
  strip.suspend();
  backupConfig();
  if (!Update.begin(size)) {
    strip.resume();
    UsermodManager::onUpdateBegin(false);
    return reply(i, 500, "{\"error\":\"no space\"}");
  }
  ota.active = true;
  ota.id = i;
  ota.size = size;
  ota.got = 0;
  ota.releaseSeen = false;
  ota.tailLen = 0;
  ota.last = millis();
  strlcpy(ota.sha, sha, sizeof(ota.sha));
  mbedtls_sha256_init(&ota.ctx);
  mbedtls_sha256_starts_ret(&ota.ctx, 0);
}

void otaChunk(const uint8_t *d, size_t len) {
  if (!ota.active) return;
  if (ota.got == 0 && d[0] != 0xE9) return otaFail("not a firmware image");
  if (ota.got + len > ota.size) return otaFail("too long");
  // The image must be built for this board: look for our release name, also across a chunk border.
  const char *rel = releaseString;
  const size_t rl = strlen(rel);
  if (!ota.releaseSeen && rl && rl < sizeof(ota.tail)) {
    char *join = static_cast<char *>(malloc(ota.tailLen + len));
    if (join) {
      memcpy(join, ota.tail, ota.tailLen);
      memcpy(join + ota.tailLen, d, len);
      if (memmem(join, ota.tailLen + len, rel, rl)) ota.releaseSeen = true;
      const size_t keep = min(rl - 1, ota.tailLen + len);
      memcpy(ota.tail, join + ota.tailLen + len - keep, keep);
      ota.tailLen = keep;
      free(join);
    }
  }
  mbedtls_sha256_update_ret(&ota.ctx, d, len);
  if (Update.write(const_cast<uint8_t *>(d), len) != len) return otaFail("write failed");
  ota.got += len;
  ota.last = millis();
  if (ota.got < ota.size) return;

  uint8_t h[32];
  char hex[65];
  mbedtls_sha256_finish_ret(&ota.ctx, h);
  for (int k = 0; k < 32; k++) sprintf(hex + k * 2, "%02x", h[k]);
  if (strcmp(hex, ota.sha) != 0) return otaFail("checksum");
  if (!ota.releaseSeen) return otaFail("wrong board");
  mbedtls_sha256_free(&ota.ctx);
  ota.active = false;
  if (!Update.end(true)) {  // also verifies the image before switching the boot partition
    strip.resume();
    UsermodManager::onUpdateBegin(false);
    return reply(ota.id, 500, "{\"error\":\"verify failed\"}");
  }
  bootloopCheckOTA();
  reply(ota.id, 200, "{\"success\":true}");
  doReboot = true;
}

void sendFile(uint32_t i, const char *path) {
  File f = WLED_FS.open(path, "r");
  if (!f) return reply(i, 404);
  const size_t size = f.size();
  if (size == 0 || size > MAX_FILE) { f.close(); return reply(i, size ? 507 : 404); }
  char *b = static_cast<char *>(malloc(size + 64));
  if (!b) { f.close(); return reply(i, 507); }
  size_t n = snprintf_P(b, 48, PSTR("{\"t\":\"res\",\"i\":%u,\"s\":200,\"b\":"), i);
  n += f.read(reinterpret_cast<uint8_t *>(b + n), size);
  f.close();
  b[n++] = '}';
  sendOwned(b, n);
}

// Fills the JSON buffer with {"t":"res","i":…,"s":200,"b":…} for a GET. Caller holds the lock.
bool buildGet(uint32_t i, const char *p) {
  pDoc->clear();
  JsonObject root = pDoc->to<JsonObject>();
  root["t"] = F("res");
  root["i"] = i;
  root["s"] = 200;
  if (!strcmp_P(p, PSTR("/json/eff")) || !strcmp_P(p, PSTR("/json/fxdata"))) {
    JsonArray a = root.createNestedArray("b");
    if (p[6] == 'e') serializeModeNames(a);
    else {
      char line[256];
      for (size_t fx = 0; fx < strip.getModeCount(); fx++) {
        strncpy_P(line, strip.getModeData(fx), sizeof(line) - 1);
        line[sizeof(line) - 1] = 0;
        if (!line[0]) continue;                     // same rule as WLED's /json/fxdata
        const char *at = strchr(line, '@');
        a.add(String(at ? at + 1 : ""));            // String = copied into the document
      }
    }
    return true;
  }
  if (!strcmp_P(p, PSTR("/json/pal"))) { root["b"] = serialized((const __FlashStringHelper *)JSON_palette_names); return true; }
  JsonObject b = root.createNestedObject("b");
  if (!strcmp_P(p, PSTR("/json/state"))) serializeState(b);
  else if (!strcmp_P(p, PSTR("/json/info"))) serializeInfo(b);
  else if (!strcmp_P(p, PSTR("/json/cfg"))) serializeConfig(b);
  else if (!strcmp_P(p, PSTR("/json")) || !strcmp_P(p, PSTR("/json/si"))) {
    JsonObject st = b.createNestedObject("state");
    serializeState(st);
    JsonObject inf = b.createNestedObject("info");
    serializeInfo(inf);
    if (!p[5]) {
      JsonArray eff = b.createNestedArray(F("effects"));
      serializeModeNames(eff);
      b[F("palettes")] = serialized((const __FlashStringHelper *)JSON_palette_names);
    }
  } else return false;
  return true;
}

void pushState() {
  if (!helloOk || !requestJSONBufferLock(JSON_LOCK_REMOTE)) return;
  JsonObject root = pDoc->to<JsonObject>();
  root["t"] = F("state");
  JsonObject b = root.createNestedObject("b");
  JsonObject st = b.createNestedObject("state");
  inRemote = true;  // hides the pairing code from what the phones receive
  serializeState(st);
  JsonObject inf = b.createNestedObject("info");
  serializeInfo(inf);
  inRemote = false;
  sendDoc();
  releaseJSONBufferLock();
  lastPush = millis();
}

void handleText(char *data, size_t len) {
  if (!requestJSONBufferLock(JSON_LOCK_REMOTE)) return;  // busy: the relay answers the phone with a timeout
  if (deserializeJson(*pDoc, data, len)) { releaseJSONBufferLock(); return; }
  JsonObject root = pDoc->as<JsonObject>();
  const String t = root["t"] | "";
  const uint32_t i = root["i"] | 0;

  if (t == F("ok")) { helloOk = true; phones = root[F("phones")] | 0; pushAt = millis() | 1; }
  else if (t == F("phones")) {
    const uint8_t n = root["n"] | 0;
    if (root[F("claimed")] | false) pairCode[0] = 0;  // the code was just used; stop showing it
    phones = n;
  }
  else if (t == F("revoked")) { if (!(root[F("locked")] | false)) phones = 0; }
  // "Only my account" – only ever from the relay, which checked that the owner asked (never from the home network)
  else if (t == F("lock")) {
    char b[96];
    if (root["on"] | false) snprintf_P(b, sizeof(b), PSTR("{\"t\":\"lock\",\"on\":true,\"key\":\"%s\"}"), PerkunoLock::enable());
    else { PerkunoLock::disable(); strcpy_P(b, PSTR("{\"t\":\"lock\",\"on\":false}")); }
    releaseJSONBufferLock();
    sendOwned(strdup(b), strlen(b));
    return;
  } else if (t == F("rotate")) {
    char b[96];
    snprintf_P(b, sizeof(b), PSTR("{\"t\":\"key\",\"key\":\"%s\"}"), PerkunoLock::rotate());
    releaseJSONBufferLock();
    if (PerkunoLock::locked()) sendOwned(strdup(b), strlen(b));
    return;
  } else if (t == F("peers")) {
    PerkunoLock::setPeers(root[F("ips")].as<JsonArray>(), root[F("gk")] | "");
  }
  else if (t == F("pair")) {
    strlcpy(pairCode, root[F("code")] | "", sizeof(pairCode));
    pairUntil = millis() + 1000UL * (root[F("ttl")] | 600);
  } else if (t == F("ws")) {
    JsonObject b = root["b"];
    if (!b.isNull()) {
      const bool verbose = (b["v"] | false) && b.size() == 1;
      inRemote = true;  // readFromJsonState ignores the home-only switches
      if (!verbose) deserializeState(b);
      inRemote = false;
      pushAt = millis() | 1;
    }
  } else if (t == F("req")) {
    const String m = root["m"] | "";
    const String p = root["p"] | "";
    if (m == F("GET")) {
      if (p == F("/presets.json") || p == F("/fav.json")) { releaseJSONBufferLock(); return sendFile(i, p.c_str()); }
      inRemote = true;
      const bool ok = buildGet(i, p.c_str());
      inRemote = false;
      if (!ok) { releaseJSONBufferLock(); return reply(i, 404); }
      if (!sendDoc()) { releaseJSONBufferLock(); return reply(i, 507); }
    } else if (m == F("POST") && p == F("/update")) {
      const size_t size = root[F("size")] | 0;
      const String sha = root[F("sha256")] | "";
      releaseJSONBufferLock();
      return otaBegin(i, size, sha.c_str());
    } else if (m == F("POST") && p == F("/fav.json")) {
      JsonArray b = root["b"];
      File f = b.isNull() || measureJson(b) > 2048 ? File() : WLED_FS.open(F("/fav.json"), "w");
      if (f) { serializeJson(b, f); f.close(); }
      releaseJSONBufferLock();
      return reply(i, f ? 200 : 400, f ? "{\"success\":true}" : "null");
    } else if (m == F("POST") && (p == F("/json") || p == F("/json/state"))) {
      JsonObject b = root["b"];
      if (b.isNull()) { releaseJSONBufferLock(); return reply(i, 400); }
      inRemote = true;
      const bool verbose = deserializeState(b);
      bool sent = false;
      if (verbose) sent = buildGet(i, "/json/si") && sendDoc();
      inRemote = false;
      releaseJSONBufferLock();
      if (!sent) reply(i, 200, "{\"success\":true}");
      return;
    } else if (m == F("POST") && p == F("/json/cfg")) {
      JsonObject b = root["b"];
      if (b.isNull()) { releaseJSONBufferLock(); return reply(i, 400); }
      if (!correctPIN && strlen(settingsPIN) > 0) { releaseJSONBufferLock(); return reply(i, 401); }  // same rule as WLED
      JsonObject mine = b["um"][F("Perkuno")];
      if (!mine.isNull()) mine.remove(F("remote"));  // the remote switch is home-only
      if (deserializeConfig(b)) configNeedsWrite = true;
      releaseJSONBufferLock();
      return reply(i, 200, "{\"success\":true}");
    } else { releaseJSONBufferLock(); return reply(i, 403); }
  }
  releaseJSONBufferLock();
}

}  // namespace

bool enabled() { return on; }
bool handlingRemote() { return inRemote; }

void setEnabled(bool v) {
  if (v == on) return;
  if (!v && PerkunoLock::locked()) return;  // locked: the relay must stay reachable (the owner unlocks first)
  on = v;
  configNeedsWrite = true;
}

void requestPair() {
  if (on) wantPair = true;
}

void unlinkAll() {
  if (!PerkunoLock::locked()) wantUnlink = true;  // locked: would take the decoration from its owner; unlock first
}

void onStateChange() {
  if (helloOk && !pushAt) pushAt = (millis() + 250) | 1;
}

void loop() {
  if (wantUnlink) {
    // Works offline too: with a new key the relay sees a different decoration, so the old tokens lead nowhere.
    wantUnlink = false;
    if (helloOk) sendSimple("revoke");
    phones = 0;
    pairCode[0] = 0;
    newKey();
    wantReconnect = true;  // the socket task reconnects, the hello then carries the new key
  }
  if (toki.getTimeSource() >= TOKI_TS_SEC) wledTime = toki.second();
  const bool want = (on && WLED_CONNECTED) || (ota.active && wantRun);
  if (want && !wantRun) start();
  else if (!want && wantRun) stop();

  Msg *m;
  for (int n = ota.active ? 8 : 3; n > 0 && rx && xQueueReceive(rx, &m, 0) == pdTRUE; n--) {
    switch (m->type) {
      case EV_UP: {
        linkUp = true;
        helloOk = false;
        if (requestJSONBufferLock(JSON_LOCK_REMOTE)) {
          JsonObject h = pDoc->to<JsonObject>();
          h["t"] = F("hello");
          h[F("key")] = key;
          h[F("name")] = serverDescription;
          h["fw"] = perkunoFwVersion;
          h[F("locked")] = PerkunoLock::locked();
          h[F("ip")] = Network.localIP().toString();
          h[F("mac")] = escapedMac;
          sendDoc();
          releaseJSONBufferLock();
        }
        break;
      }
      case EV_DOWN:
        linkUp = helloOk = false;
        pairCode[0] = 0;
        otaFail("connection lost");
        break;
      case EV_TEXT: handleText(m->data, m->len); break;
      case EV_BIN: otaChunk(reinterpret_cast<uint8_t *>(m->data), m->len); break;
    }
    free(m->data);
    delete m;
  }

  const unsigned long now = millis();
  if (ota.active && now - ota.last > OTA_IDLE_MS) otaFail("upload stalled");
  if (wantPair && helloOk) { wantPair = false; sendSimple("pair"); }
  if (pairCode[0] && (long)(now - pairUntil) >= 0) pairCode[0] = 0;
  if (pushAt && (long)(now - pushAt) >= 0 && now - lastPush > 400 && !ota.active) { pushAt = 0; pushState(); }
}

// /json/info → perkuno.remote
void addInfo(JsonObject perkuno) {
  JsonObject r = perkuno.createNestedObject(F("remote"));
  r["on"] = on;
  r[F("conn")] = helloOk;
  r[F("phones")] = phones;
  if (inRemote) return;  // a phone that is away from home never sees a pairing code
  r[F("link")] = F(PERKUNO_RELAY_LINK);
  if (on && !helloOk && lastErr != LINK_ERR_NONE) {
    static const char *const names[] = {"", "time", "tls", "ws", "lost", "dns", "tcp"};
    r[F("err")] = names[lastErr];
    if (lastErr == LINK_ERR_TLS) r[F("tls")] = lastTlsErr;
  }
  if (lastDrop[0]) {  // last interruption, kept while reconnected
    r[F("drop")] = lastDrop;
  }
  if (pairCode[0]) {
    r[F("code")] = pairCode;
    r[F("ttl")] = (pairUntil - millis()) / 1000;
  }
}

void readConfig(JsonObject top) { on = top[F("remote")] | on; }
void addConfig(JsonObject top) { top[F("remote")] = on; }

}  // namespace PerkunoRemote
