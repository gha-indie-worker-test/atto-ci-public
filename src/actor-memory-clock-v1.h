#ifndef ATTO_ACTOR_MEMORY_CLOCK_V1_H
#define ATTO_ACTOR_MEMORY_CLOCK_V1_H
#include <stdint.h>
#include <stddef.h>

/* Reference host admission only. Caller must validate metadata and establish
 * all four identity matches from trusted registry values, not the guest.
 * One owner/lock per state; this is not a concurrent publication API. */
typedef struct {
    uint64_t tick;
    uint32_t initialized;
} atto_memory_clock_v1;

/* Five bits: process ID, process generation, actor ID, actor generation,
 * and complete record validation. All must hold, no extra bits accepted. */
#define ATTO_MEMORY_CLOCK_VALID_FLAGS UINT32_C(31)

static inline int atto_memory_clock_parse_v1(const unsigned char *digits,
                                             size_t length, uint64_t *out) {
    if (!digits || !out || length == 0 || length > 20 ||
        (length > 1 && digits[0] == '0')) return 0;
    uint64_t value = 0;
    for (size_t i = 0; i < length; ++i) {
        unsigned char byte = digits[i];
        if (byte < '0' || byte > '9') return 0;
        uint64_t digit = (uint64_t)(byte - '0');
        if (value > (UINT64_MAX - digit) / UINT64_C(10)) return 0;
        value = value * UINT64_C(10) + digit;
    }
    *out = value;
    return 1;
}

static inline int atto_memory_clock_admit_v1(atto_memory_clock_v1 *state,
                                             const unsigned char *digits,
                                             size_t length, uint32_t flags) {
    uint64_t candidate;
    if (!state || state->initialized > 1 ||
        flags != ATTO_MEMORY_CLOCK_VALID_FLAGS ||
        !atto_memory_clock_parse_v1(digits, length, &candidate)) return 0;
    if (state->initialized && candidate <= state->tick) return 0;
    state->tick = candidate;
    state->initialized = 1;
    return 1;
}
#endif
