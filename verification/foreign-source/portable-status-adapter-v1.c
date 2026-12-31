/* Standalone semantic adapter reference, not a production compiler/runtime ABI.
 * Caller owns a valid writable i64 slot (or NULL). No concurrent access.
 * Wasm returns (status, value); failure payloads must be canonical zero.
 */
#include <stdint.h>
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <limits.h>

static int32_t commit_result(int32_t status, int64_t value, int64_t *out) {
    if (out == NULL) return 3;
    if (status == 0) { *out = value; return 0; }
    if ((status == 1 || status == 2) && value == 0) return status;
    return 3;
}

typedef int32_t (*adapter)(int32_t, int64_t, int64_t *);

/* Independent table oracle: status 0 always commits; statuses 1/2 are valid
 * only with zero payload. All other combinations are invalid, noncommitting. */
static int check(adapter fn, int32_t status, int64_t value, int64_t prior) {
    int64_t slots[3] = {INT64_C(0x13579bdf), prior, INT64_C(0x2468ace0)};
    int32_t expected = 3;
    int64_t want = prior;
    if (status == 0) { expected = 0; want = value; }
    else if (value == 0) {
        switch (status) { case 1: expected = 1; break; case 2: expected = 2; break; default: break; }
    }
    const int32_t actual = fn(status, value, &slots[1]);
    return actual == expected && slots[1] == want &&
           slots[0] == INT64_C(0x13579bdf) && slots[2] == INT64_C(0x2468ace0);
}

static int32_t mutant_store_failure(int32_t s, int64_t v, int64_t *o) {
    if (o != NULL) *o = v;
    return commit_result(s, v, o);
}
static int32_t mutant_accept_payload(int32_t s, int64_t v, int64_t *o) {
    if (o != NULL && (s == 1 || s == 2)) return s;
    return commit_result(s, v, o);
}
static int32_t mutant_status_alias(int32_t s, int64_t v, int64_t *o) {
    return commit_result((int32_t)((uint32_t)s & 3u), v, o);
}
static int32_t mutant_canary(int32_t s, int64_t v, int64_t *o) {
    if (o != NULL) o[1] = 0;
    return commit_result(s, v, o);
}

int main(void) {
    static const int64_t values[] = {INT64_MIN, INT64_MIN+1, -4294967296LL, -42, -1, 0, 1, 42, 4294967296LL, INT64_MAX-1, INT64_MAX};
    static const int32_t wide[] = {INT32_MIN, INT32_MIN+1, -65536, -257, -1, 256, 65536, INT32_MAX};
    unsigned long long observations = 0;
    for (int i = 0; i < 264; ++i) {
        int32_t status = i < 256 ? i : wide[i-256];
        for (size_t v = 0; v < sizeof(values)/sizeof(values[0]); ++v) {
            for (size_t p = 0; p < sizeof(values)/sizeof(values[0]); ++p) {
                if (!check(commit_result, status, values[v], values[p])) return 1;
                ++observations;
            }
            if (commit_result(status, values[v], NULL) != 3) return 2;
        }
    }
    if (check(mutant_store_failure, 1, 0, 42) ||
        check(mutant_accept_payload, 2, 7, 42) ||
        check(mutant_status_alias, 256, 42, 0) ||
        check(mutant_canary, 0, 42, 0)) return 3;
    if (observations != 31944) return 4;
    printf("PORTABLE_STATUS_ADAPTER_PASS observations=%llu null_controls=2904 mutants=4\n", observations);
    return 0;
}
