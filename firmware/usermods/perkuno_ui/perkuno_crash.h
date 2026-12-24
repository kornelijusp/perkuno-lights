// Where the firmware crashed. The framework is built without core dumps, and a decoration hangs far from any serial cable,
// so the panic handler is wrapped (linker flag --wrap=esp_panic_handler) and leaves a short note in RTC memory, which
// survives the restart. Decode with: xtensa-esp32-elf-addr2line -pfiaC -e firmware/out/<same version>.elf <addresses>
#pragma once
#include <stdint.h>

namespace PerkunoCrash {
// "<fw> <task> <core> <kind>:<cause> <address> <pc>,<caller>,…" of the last crash since the power came, "" = none.
const char *last();
uint32_t ago();                     // restarts since that crash: 0 = it is the reason of this start
void setup(const char *fwVersion);  // once, early in setup()
}  // namespace PerkunoCrash
