#include "../src/actor-memory-ledger-delta-v1.h"
#include <stdio.h>
#include <inttypes.h>
int main(void) {
    uint64_t a0, f0, a1, f1; int n;
    while ((n=scanf("%" SCNu64 " %" SCNu64 " %" SCNu64 " %" SCNu64,&a0,&f0,&a1,&f1))==4) {
        atto_memory_ledger_delta_v1 out={UINT64_MAX,UINT64_MAX,INT64_MIN};
        int ok=atto_memory_ledger_delta_checked_v1(a0,f0,a1,f1,&out);
        printf("%d %" PRIu64 " %" PRIu64 " %" PRId64 "\n",ok,out.allocated,out.freed,out.net);
    }
    return n==EOF && !ferror(stdin)?0:2;
}
