// Runs in the ESP32 emulator (see run.sh), never on a decoration. The network is a fake Ethernet interface: frames are
// handed to the network stack by the test, so nothing has to be connected and every run is the same.
//   phase 0  the two mDNS packets of wled/WLED#6005: a question marked "more follows" (TC), then a list of the
//            decoration's own answers. The framework's mDNS reads through a null pointer; the patched one survives.
//   phase 1… other kinds of crash, to check what perkuno_crash.cpp records.
#include <Arduino.h>
#include <esp_event.h>
#include <esp_netif.h>
#include <mdns.h>
#include <string>
#include "../../../usermods/perkuno_ui/perkuno_crash.cpp"

RTC_NOINIT_ATTR uint32_t phaseMagic, phase;
static esp_netif_t *nif;
static volatile uint32_t sent;
struct Drv { esp_netif_driver_base_t base; } drv;

static esp_err_t transmit(void *, void *buf, size_t len) { sent++; return ESP_OK; }
static void freeRx(void *, void *b) { free(b); }
static esp_err_t attach(esp_netif_t *n, void *) {
  drv.base.netif = n;
  esp_netif_driver_ifconfig_t c = {};
  c.handle = &drv;
  c.transmit = transmit;
  c.driver_free_rx_buffer = freeRx;
  return esp_netif_set_driver_config(n, &c);
}

static std::string u16(uint16_t v) { return {(char)(v >> 8), (char)v}; }
static std::string u32(uint32_t v) { return u16(v >> 16) + u16(v); }
static std::string name(const char *dotted) {
  std::string out;
  for (const char *p = dotted; *p;) { const char *e = strchrnul(p, '.'); out += (char)(e - p); out.append(p, e - p); p = *e ? e + 1 : e; }
  return out + '\0';
}
static std::string record(const char *owner, uint16_t type, const std::string &data) {
  return name(owner) + u16(type) + u16(1) + u32(4500) + u16(data.size()) + data;
}

static void receive(const std::string &dns) {  // from 192.168.4.9:5353 to the mDNS group
  const std::string udp = u16(5353) + u16(5353) + u16(8 + dns.size()) + u16(0) + dns;
  std::string ip = std::string("\x45\x00", 2) + u16(20 + udp.size()) + u32(0x00010000) + std::string("\xff\x11\x00\x00", 4) + std::string("\xc0\xa8\x04\x09\xe0\x00\x00\xfb", 8);
  uint32_t sum = 0;
  for (int i = 0; i < 20; i += 2) sum += ((uint8_t)ip[i] << 8) | (uint8_t)ip[i + 1];
  sum = (sum >> 16) + (sum & 0xFFFF); sum += sum >> 16;
  ip.replace(10, 2, u16(~sum));
  const std::string f = std::string("\x01\x00\x5e\x00\x00\xfb\x02\x00\x00\x00\x00\x09\x08\x00", 14) + ip + udp;
  void *b = malloc(f.size());
  memcpy(b, f.data(), f.size());
  esp_netif_receive(nif, b, f.size(), nullptr);
}

static void startNetwork() {
  esp_netif_init();
  esp_event_loop_create_default();
  esp_netif_config_t cfg = ESP_NETIF_DEFAULT_ETH();
  nif = esp_netif_new(&cfg);
  drv.base.post_attach = attach;
  esp_netif_attach(nif, &drv);
  uint8_t mac[6] = {2, 0, 0, 0, 0, 1};
  esp_netif_set_mac(nif, mac);
  esp_netif_dhcpc_stop(nif);
  esp_netif_ip_info_t ip = {};
  ip.ip.addr = esp_ip4addr_aton("192.168.4.1");
  ip.netmask.addr = esp_ip4addr_aton("255.255.255.0");
  esp_netif_set_ip_info(nif, &ip);
  esp_netif_action_start(nif, nullptr, 0, nullptr);
  esp_netif_action_connected(nif, nullptr, 0, nullptr);
  // as WLED does (wled.cpp initInterfaces())
  mdns_init();
  mdns_hostname_set("wled-ad63c4");
  mdns_service_add(NULL, "_http", "_tcp", 80, NULL, 0);
  mdns_service_add(NULL, "_wled", "_tcp", 80, NULL, 0);
  mdns_service_txt_item_set("_wled", "_tcp", "mac", "d4e9f4ad63c4");
}

static void mdnsPackets(int records) {
  const char *svc = "_wled._tcp.local", *inst = "wled-ad63c4._wled._tcp.local";
  const std::string recs[4] = {
      record(svc, 12, name(inst)), record(inst, 33, u16(0) + u16(0) + u16(80) + name("wled-ad63c4.local")),
      record(inst, 16, std::string("\x10mac=d4e9f4ad63c4")), record(svc, 12, name(inst))};
  std::string known = u16(0) + u16(0x0200) + u16(0) + u16(records) + u32(0);
  for (int i = 0; i < records; i++) known += recs[i];
  receive(u16(7) + u16(0x0200) + u16(1) + u16(0) + u32(0) + name(svc) + u16(12) + u16(1));
  receive(known);
  delay(600);
}

void setup() {
  Serial.begin(115200);
  if (phaseMagic != 0x7E57 || esp_reset_reason() == ESP_RST_POWERON) { phaseMagic = 0x7E57; phase = 0; }
  PerkunoCrash::setup("9.9.9");
  Serial.printf("\nBOOT phase=%u reset=%d last=[%s] ago=%u\n", phase, esp_reset_reason(), PerkunoCrash::last(), PerkunoCrash::ago());
  switch (phase++) {
    case 0:
      startNetwork();
      delay(4000);  // probing and announcing
      sent = 0;
      receive(u16(7) + u16(0) + u16(1) + u16(0) + u32(0) + name("_wled._tcp.local") + u16(12) + u16(1));
      delay(600);
      Serial.printf("mdns answers a plain question: %s\n", sent ? "yes" : "NO");
      mdnsPackets(3);
      Serial.println("MDNS control (3 records) survived");
      for (int i = 0; i < 20; i++) mdnsPackets(4);
      sent = 0;
      receive(u16(7) + u16(0) + u16(1) + u16(0) + u32(0) + name("_wled._tcp.local") + u16(12) + u16(1));
      delay(600);
      Serial.printf("MDNS crash packets (20x4 records) survived, still answers: %s\n", sent ? "yes" : "NO");
      esp_restart();
    case 1: abort();
    case 2:  // stack overflow: the end of the stack is overwritten, found at the next task switch
      xTaskCreate([](void *) { memset(pxTaskGetStackStart(nullptr), 0, 32); vTaskDelay(1); vTaskDelete(nullptr); }, "greedy", 3000, nullptr, 5, nullptr);
      delay(2000);
      break;
    case 3: *(volatile uint32_t *)0x4 = 1; break;
    case 4: { void (*volatile f)() = nullptr; f(); break; }
    case 5:  // core 0 never idle: the task watchdog (10 s)
      xTaskCreatePinnedToCore([](void *) { for (;;) {} }, "endless", 3000, nullptr, 5, nullptr, 0);
      delay(15000);
      break;
    case 6: esp_restart();  // an ordinary restart: the crash before it must not look like its reason
    default: Serial.println("ALL DONE");
  }
}
void loop() { delay(1000); }
