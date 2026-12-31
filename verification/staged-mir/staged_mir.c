/* HOST_ONLY: bounded scalar plan, not an Atto compiler or synchronization primitive. */
#include <stdint.h>
#define MAX_OPS 8
#define MAX_SLOTS 4
/* op: 0=copy slot, 1=checked add slot, 2=checked add immediate. */
static int64_t input[MAX_SLOTS], output[MAX_SLOTS];
static int64_t immediate[MAX_OPS];
static uint32_t opcode[MAX_OPS], destination[MAX_OPS], source[MAX_OPS];
int64_t *input_ptr(void) { return input; }
int64_t *output_ptr(void) { return output; }
int64_t *immediate_ptr(void) { return immediate; }
uint32_t *opcode_ptr(void) { return opcode; }
uint32_t *destination_ptr(void) { return destination; }
uint32_t *source_ptr(void) { return source; }
/* 0 commit, 1 invalid plan, 2 unauthorized, 3 overflow, 4 cancel.
 * Output is a proposed snapshot, NOT an in-place actor publication.
 * The caller must serialize authorization/commit and disallow buffer races. */
int execute(uint32_t slots, uint32_t count, uint32_t writable,
            uint32_t authorized, uint32_t cancel_at) {
    int64_t scratch[MAX_SLOTS];
    for (uint32_t i = 0; i < MAX_SLOTS; ++i) output[i] = input[i];
    if (!slots || slots > MAX_SLOTS || count > MAX_OPS ||
        writable >> slots || authorized > 1 || cancel_at > count+1) return 1;
    for (uint32_t i = 0; i < count; ++i) {
        if (opcode[i] > 2 || destination[i] >= slots ||
            !(writable & (1u << destination[i])) ||
            (opcode[i] != 2 && source[i] >= slots) ||
            (opcode[i] == 2 && source[i] != 0) ||
            (opcode[i] != 2 && immediate[i] != 0)) return 1;
    }
    if (!authorized) return 2;
    for (uint32_t i = 0; i < MAX_SLOTS; ++i) scratch[i] = input[i];
    for (uint32_t i = 0; i < count; ++i) {
        if (cancel_at == i) return 4;
        uint32_t d = destination[i];
        if (opcode[i] == 0) scratch[d] = scratch[source[i]];
        else {
            int64_t rhs = opcode[i] == 1 ? scratch[source[i]] : immediate[i];
            int64_t sum;
            if (__builtin_add_overflow(scratch[d], rhs, &sum)) return 3;
            scratch[d] = sum;
        }
    }
    if (cancel_at == count) return 4;
    for (uint32_t i = 0; i < slots; ++i) output[i] = scratch[i];
    return 0;
}
