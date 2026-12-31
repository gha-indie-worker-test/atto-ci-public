/* Freestanding Wasm test shim, not a guest ABI. */
#include "../src/actor-memory-clock-v1.h"
static atto_memory_clock_v1 state;
static unsigned char input[20];
uintptr_t clock_input(void) { return (uintptr_t)input; }
void clock_reset(uint32_t initialized, uint64_t tick) {
    state.initialized = initialized;
    state.tick = tick;
}
uint32_t clock_admit(uint32_t length, uint32_t flags) {
    return (uint32_t)atto_memory_clock_admit_v1(&state, input, length, flags);
}
uint64_t clock_tick(void) { return state.tick; }
uint32_t clock_initialized(void) { return state.initialized; }
