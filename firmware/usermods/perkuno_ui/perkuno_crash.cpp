#include "perkuno_crash.h"
#include <stdio.h>
#include <string.h>
#include <esp_attr.h>
#include <esp_debug_helpers.h>
#include <esp_private/panic_internal.h>
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>
#include <freertos/xtensa_context.h>
#include <soc/soc_memory_layout.h>

namespace {

constexpr uint32_t MAGIC = 0x5051DEAD;
constexpr uint32_t DEPTH = 14;

struct Note {
  uint32_t magic;
  uint32_t kind, cause, addr, core, depth, ago;
  uint32_t pc[DEPTH];
  char task[16];
  char fw[12];
};
RTC_NOINIT_ATTR Note note;
char fw[12] = "";
char text[232] = "";
uint32_t restarts = 0;

void copyText(char *to, const char *from, size_t size) {  // printable characters only: this ends up in JSON
  size_t n = 0;
  for (; from && n + 1 < size && from[n] > ' ' && from[n] < 127 && from[n] != '"' && from[n] != '\\'; n++) to[n] = from[n];
  to[n] = 0;
}

}  // namespace

extern "C" {
extern void *volatile pxCurrentTCB[];
void __real_esp_panic_handler(panic_info_t *info);

// Runs with interrupts off and the system broken: no heap, no locks, no printing. Then the framework goes on as usual.
void __wrap_esp_panic_handler(panic_info_t *info) {
  static bool entered = false;  // a crash in here must not come back to here
  if (!entered && info && info->frame) {
    entered = true;
    const XtExcFrame *f = static_cast<const XtExcFrame *>(info->frame);
    note.magic = 0;
    note.kind = g_panic_abort ? (uint32_t)PANIC_EXCEPTION_ABORT : (uint32_t)info->exception;
    note.cause = f->exccause;
    note.addr = f->excvaddr;
    note.core = info->core;
    copyText(note.fw, fw, sizeof(note.fw));
    note.task[0] = 0;
    void *tcb = info->core >= 0 && info->core < portNUM_PROCESSORS ? pxCurrentTCB[info->core] : nullptr;
    if (esp_ptr_in_dram(tcb)) copyText(note.task, pcTaskGetName(tcb), sizeof(note.task));
    // the same walk as esp_backtrace_print_from_frame()
    esp_backtrace_frame_t s = {};
    s.pc = f->pc;
    s.sp = f->a1;
    s.next_pc = f->a0;
    s.exc_frame = f;
    note.ago = 0;
    note.depth = 0;
    note.pc[note.depth++] = esp_cpu_process_stack_pc(s.pc);
    while (note.depth < DEPTH && s.next_pc != 0 && esp_stack_ptr_is_sane(s.sp)) {
      const bool sane = esp_backtrace_get_next_frame(&s);
      note.pc[note.depth++] = esp_cpu_process_stack_pc(s.pc);
      if (!sane) break;
    }
    note.magic = MAGIC;
  }
  __real_esp_panic_handler(info);
}
}

namespace PerkunoCrash {

void setup(const char *fwVersion) {
  strlcpy(fw, fwVersion, sizeof(fw));
  if (note.magic != MAGIC || note.depth > DEPTH) return;  // power-on, or never crashed
  restarts = note.ago++;
  note.task[sizeof(note.task) - 1] = note.fw[sizeof(note.fw) - 1] = 0;
  char task[sizeof(note.task)], ver[sizeof(note.fw)];
  copyText(task, note.task, sizeof(task));
  copyText(ver, note.fw, sizeof(ver));
  static const char *const kinds[] = {"debug", "int_wdt", "task_wdt", "abort", "fault"};
  int n = snprintf(text, sizeof(text), "%s %s %u %s:%u %08x ", ver, task, note.core, note.kind < 5 ? kinds[note.kind] : "?", note.cause, note.addr);
  for (uint32_t i = 0; i < note.depth && n > 0 && n < (int)sizeof(text) - 10; i++) n += snprintf(text + n, sizeof(text) - n, i ? ",%08x" : "%08x", note.pc[i]);
}

const char *last() { return text; }
uint32_t ago() { return restarts; }

}  // namespace PerkunoCrash
