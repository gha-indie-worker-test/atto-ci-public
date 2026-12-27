#include <stdint.h>
#include <limits.h>

static int64_t output;
static unsigned trace;

/* Reference only: two sequential checked calls, followed by a single commit. */
int run_sequence(int64_t a, int64_t b, int64_t prior) {
    output = prior;
    trace = 1;
    if (a == INT64_MIN) return 0;
    int64_t x = a < 0 ? -a : a;
    trace = 12;
    if (b == INT64_MIN) return 0;
    int64_t y = b < 0 ? -b : b;
    output = x > y ? x : y;
    return 1;
}
int64_t sequence_output(void) { return output; }
unsigned sequence_trace(void) { return trace; }
