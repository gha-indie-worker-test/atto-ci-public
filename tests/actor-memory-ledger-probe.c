#include "../src/actor-memory-ledger-v1.h"
#include <stdio.h>
#include <inttypes.h>
#include <string.h>
int main(void) {
    atto_memory_ledger_v1 state = {0};
    char tick[32]; unsigned flags, present;
    uint64_t alloc, freed;
    int n;
    while ((n=scanf("%31s %u %u %" SCNu64 " %" SCNu64, tick,&flags,&present,&alloc,&freed)) == 5) {
        if (!strcmp(tick,"reset")) { state=(atto_memory_ledger_v1){0}; continue; }
        int ok=atto_memory_ledger_admit_v1(&state,(const unsigned char *)tick,strlen(tick),flags,present,alloc,freed);
        printf("%d %u %" PRIu64 " %u %" PRIu64 " %" PRIu64 "\n",ok,state.clock.initialized,state.clock.tick,state.known,state.allocated,state.freed);
    }
    return n == EOF && !ferror(stdin) ? 0 : 2;
}
