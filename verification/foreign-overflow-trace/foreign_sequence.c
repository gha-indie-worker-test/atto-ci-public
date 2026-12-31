#include <stdint.h>
#include <limits.h>

/* Standalone reference ABI, not production Atto lowering. Trace entries are
 * written at each actual operation invocation; failure returns the supplied sentinel unchanged. */
static uint32_t trace;
static uint32_t calls;
static void record(uint32_t operation) {
    trace = (trace << 4) | operation;
    ++calls;
}
static int absolute(int64_t value, int64_t *out) {
    record(1);
    if (value == INT64_MIN) return 0;
    *out = value < 0 ? -value : value;
    return 1;
}
static int64_t minimum(int64_t left, int64_t right) {
    record(2);
    return left < right ? left : right;
}
static int64_t maximum(int64_t left, int64_t right) {
    record(3);
    return left > right ? left : right;
}
/* The test ABI is serial and non-reentrant; traces are test observations,
 * not a production concurrency or atomic publication guarantee. */
int64_t run(int64_t a, int64_t b, int64_t c, int64_t sentinel) {
    int64_t x, y, output = sentinel;
    trace = calls = 0;
    if (!absolute(a, &x)) return output;
    if (!absolute(b, &y)) return output;
    output = maximum(x, minimum(y, c));
    return output;
}
uint32_t get_trace(void) { return trace; }
uint32_t get_calls(void) { return calls; }
