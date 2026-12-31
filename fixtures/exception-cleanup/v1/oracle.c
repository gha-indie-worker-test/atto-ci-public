#include "contract.h"
#include <stdio.h>
#include <inttypes.h>
#include <limits.h>
void event(Ledger *l,unsigned id){
    if(l->events>=16){l->errors++;return;}
    l->event[l->events]=id;l->observed[l->events]=*l->out;l->events++;
}
void acquire(Ledger *l,unsigned id){
    if(l->live&(1u<<id))l->errors++;
    l->live|=1u<<id;event(l,10+id);
}
void release(Ledger *l,unsigned id){
    if(!(l->live&(1u<<id)))l->errors++;
    l->live&=~(1u<<id);event(l,40+id);
}
int main(void){
    const int64_t edge[]={INT64_MIN,-1,0,73,INT64_MAX};
    unsigned calls=0,counts[4]={0};
    for(unsigned deny=0;deny<8;deny++)for(unsigned body=0;body<3;body++)
    for(unsigned p=0;p<5;p++)for(unsigned v=0;v<5;v++){
        int64_t out=edge[p],want=edge[p];
        Ledger l={.out=&out};
        unsigned expected[8],n=0,owned=0,rc=0;
        while(owned<3 && !(deny&(1u<<owned))){expected[n++]=10+owned;owned++;}
        if(owned<3){expected[n++]=20+owned;rc=3;}
        else {expected[n++]=30+body;rc=body==2?2:0;if(rc==0)want=body==1?73:edge[v];}
        while(owned){owned--;expected[n++]=40+owned;}
        int32_t actual=execute(&l,deny,body,edge[v]);
        int ok=actual==(int32_t)rc && out==want && l.live==0 && l.errors==0 && l.events==n;
        for(unsigned i=0;i<n&&i<l.events;i++)ok=ok&&l.event[i]==expected[i]&&l.observed[i]==edge[p];
        if(!ok){fprintf(stderr,"mismatch deny=%u body=%u prior=%" PRId64 " value=%" PRId64 " status=%d expected=%u\n",deny,body,edge[p],edge[v],actual,rc);return 1;}
        counts[rc]++;calls++;
    }
    printf("CLEANUP_REFERENCE_PASS calls=%u success=%u propagated=%u denied=%u\n",calls,counts[0],counts[2],counts[3]);
    return 0;
}
