#include "contract.h"
int32_t execute(Ledger *l,unsigned deny,unsigned body_status,int64_t value){
    unsigned acquired=0;
    int32_t status=0;
    for(unsigned id=0;id<3;id++){
        if(deny & (1u<<id)){
            event(l,20+id);status=3;
#ifndef ACQUIRE_AFTER_DENIAL
            break;
#else
            continue;
#endif
        }
        acquire(l,id);acquired|=1u<<id;
    }
    if(!status){event(l,30+body_status);status=(int32_t)body_status;}
#ifdef CATCH_ALL
    if(status==1||status==2){value=73;status=0;}
#else
    if(status==1){value=73;status=0;}
#endif
#ifdef EARLY_PUBLISH
    if(!status)*l->out=value;
#endif
    for(unsigned step=0;step<3;step++){
#ifdef WRONG_ORDER
        unsigned id=step;
#else
        unsigned id=2-step;
#endif
        if(acquired & (1u<<id)){
#ifdef LEAK
            if(id==0)continue;
#endif
            release(l,id);
#ifdef DOUBLE_RELEASE
            release(l,id);
#endif
        }
    }
#ifdef WRITE_FAILURE
    *l->out=value;
#else
    if(!status)*l->out=value;
#endif
    return status;
}
