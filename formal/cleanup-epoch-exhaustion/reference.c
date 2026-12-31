#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>

/* Reference policy: exhaustion is terminal for this identity domain.
 * The caller must serialize access and prove no outstanding work. */
static bool advance(uint64_t *epoch, uint64_t limit, bool drained) {
    if (!drained || *epoch == 0 || *epoch >= limit) return false;
    ++*epoch;
    return true;
}
int main(void) {
    unsigned transitions = 0, stale_checks = 0;
    for (unsigned epoch = 0; epoch <= 255; ++epoch) {
        for (unsigned drained = 0; drained < 2; ++drained) {
            uint64_t next = epoch;
            bool ok = advance(&next, 255, drained != 0);
            assert(ok == (drained && epoch > 0 && epoch < 255));
            assert(next == (ok ? epoch + 1 : epoch));
            ++transitions;
            if (ok) {
                for (unsigned old = 1; old <= epoch; ++old) {
                    assert(old < next);
                    ++stale_checks;
                }
            }
        }
    }
    uint64_t x = UINT64_MAX - 1;
    assert(!advance(&x, UINT64_MAX, false) && x == UINT64_MAX - 1);
    assert(advance(&x, UINT64_MAX, true) && x == UINT64_MAX);
    assert(!advance(&x, UINT64_MAX, true) && x == UINT64_MAX);
    x = 0;
    assert(!advance(&x, UINT64_MAX, true) && x == 0);
    printf("EPOCH_EXHAUSTION_PASS transitions=%u stale_checks=%u boundary64=4\n", transitions, stale_checks);
    return 0;
}
