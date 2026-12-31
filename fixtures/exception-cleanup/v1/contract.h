#ifndef ATTO_CLEANUP_CONTRACT_H
#define ATTO_CLEANUP_CONTRACT_H
#include <stdint.h>
/* Reference-only bounded three-resource, nonthrowing release protocol.
 * 0 success, 1 body overflow (caught), 2 propagated body error,
 * 3 acquisition denied. Host callbacks are observations of actual ownership.
 */
typedef struct { unsigned live, events, errors; unsigned event[16]; int64_t observed[16]; int64_t *out; } Ledger;
void event(Ledger*,unsigned);
void acquire(Ledger*,unsigned);
void release(Ledger*,unsigned);
int32_t execute(Ledger*,unsigned,unsigned,int64_t);
#endif
