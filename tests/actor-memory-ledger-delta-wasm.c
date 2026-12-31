#include "../src/actor-memory-ledger-delta-v1.h"
static atto_memory_ledger_delta_v1 out;
int delta(uint64_t a0,uint64_t f0,uint64_t a1,uint64_t f1) {
    out=(atto_memory_ledger_delta_v1){UINT64_MAX,UINT64_MAX,INT64_MIN};
    return atto_memory_ledger_delta_checked_v1(a0,f0,a1,f1,&out);
}
uint64_t allocated(void){return out.allocated;}
uint64_t freed(void){return out.freed;}
int64_t net(void){return out.net;}
