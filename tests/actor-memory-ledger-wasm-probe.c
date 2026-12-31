/* Freestanding qualification shim; not an Atto guest or public ABI. */
#include "../src/actor-memory-ledger-v1.h"
static atto_memory_ledger_v1 state;
static unsigned char input[20];
uintptr_t ledger_input(void) { return (uintptr_t)input; }
void ledger_reset(void) { state = (atto_memory_ledger_v1){0}; }
uint32_t ledger_admit(uint32_t length, uint32_t flags, uint32_t present,
                      uint64_t allocated, uint64_t freed) {
    return (uint32_t)atto_memory_ledger_admit_v1(&state,input,length,flags,present,allocated,freed);
}
uint64_t ledger_tick(void) { return state.clock.tick; }
uint32_t ledger_initialized(void) { return state.clock.initialized; }
uint32_t ledger_known(void) { return state.known; }
uint64_t ledger_allocated(void) { return state.allocated; }
uint64_t ledger_freed(void) { return state.freed; }
