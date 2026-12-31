#include <assert.h>
#include <stdio.h>
#include <stdint.h>
#include <string.h>
enum { FREE, RESERVED, WRITTEN, PUBLISHED, READING, SEALED };
enum { OPEN, CLOSING, RETIRED };
enum { RESERVE, WRITE, PUBLISH, CLAIM, DELIVER, CANCEL, CLOSE, RETIRE };
typedef struct { unsigned p,g,m; } Slot; /* m=3 means no message */
typedef struct { unsigned phase; Slot s[2]; unsigned ledger[3]; } State;
typedef struct { unsigned op,i,g,m; } Action;
enum { LIMIT=3*48*48*64 };
static unsigned char seen[LIMIT];
static State queue[LIMIT];
static unsigned encode(State s) {
    unsigned k=s.phase;
    for(unsigned i=0;i<2;i++) k=k*48+s.s[i].p*8+s.s[i].g*4+s.s[i].m;
    for(unsigned i=0;i<3;i++) k=k*4+s.ledger[i];
    assert(k<LIMIT); return k;
}
static int apply(State s, Action a, State *t) {
    *t=s;
    if(a.op==CLOSE){if(s.phase!=OPEN)return 0;t->phase=CLOSING;return 1;}
    if(a.op==RETIRE){if(s.phase!=CLOSING)return 0;for(unsigned i=0;i<2;i++)if(s.s[i].p!=FREE&&s.s[i].p!=SEALED)return 0;t->phase=RETIRED;return 1;}
    if(s.phase==RETIRED)return 0;
    Slot x=s.s[a.i], *y=&t->s[a.i];
    if(a.op==RESERVE){if(s.phase!=OPEN||x.p!=FREE||x.g!=a.g||s.ledger[a.m]!=0)return 0;y->p=RESERVED;y->m=a.m;t->ledger[a.m]=1;return 1;}
    if(x.g!=a.g||x.m!=a.m)return 0;
    if(a.op==WRITE&&x.p==RESERVED){y->p=WRITTEN;return 1;}
    if(a.op==PUBLISH&&x.p==WRITTEN){y->p=PUBLISHED;return 1;}
    if(a.op==CLAIM&&x.p==PUBLISHED){y->p=READING;return 1;}
    if((a.op==DELIVER&&x.p==READING)||(a.op==CANCEL&&(x.p==RESERVED||x.p==WRITTEN))){t->ledger[x.m]=a.op==DELIVER?2:3;y->m=3;if(x.g==1)y->p=SEALED;else{y->p=FREE;y->g=1;}return 1;}
    return 0;
}
static void invariant(State s, State t) {
    unsigned owned[3]={0};
    for(unsigned i=0;i<2;i++){
        Slot x=t.s[i];assert(x.g>=s.s[i].g&&x.g<=1);
        if(x.p==FREE||x.p==SEALED)assert(x.m==3);
        else{assert(x.m<3);owned[x.m]++;assert(t.phase!=RETIRED);}
    }
    for(unsigned m=0;m<3;m++){assert(owned[m]==(t.ledger[m]==1));if(s.ledger[m]>=2)assert(t.ledger[m]==s.ledger[m]);}
}
int main(void){
    State init={OPEN,{{FREE,0,3},{FREE,0,3}},{0,0,0}};
    Action actions[74];unsigned n=0;
    actions[n++]=(Action){CLOSE,0,0,0};actions[n++]=(Action){RETIRE,0,0,0};
    for(unsigned i=0;i<2;i++)for(unsigned g=0;g<2;g++)for(unsigned m=0;m<3;m++)for(unsigned op=RESERVE;op<=CANCEL;op++)actions[n++]=(Action){op,i,g,m};
    assert(n==74);unsigned count=1;queue[0]=init;seen[encode(init)]=1;
    uint64_t checks=0,admitted=0,stale=0,retired=0,settled=0,closed=0;
    for(unsigned k=0;k<count;k++)for(unsigned j=0;j<n;j++){
        State s=queue[k],t;Action a=actions[j];int ok=apply(s,a,&t);checks++;
        if(a.op==RESERVE&&s.phase!=OPEN){closed++;assert(!ok);}
        if(a.op>=WRITE&&a.op<=CANCEL&&(s.s[a.i].g!=a.g||s.s[a.i].m!=a.m)){stale++;assert(!ok);}
        if(!ok){assert(encode(s)==encode(t));continue;}
        invariant(s,t);admitted++;if(t.phase==RETIRED)retired++;if(a.op==DELIVER||a.op==CANCEL)settled++;
        unsigned id=encode(t);if(!seen[id]){seen[id]=1;assert(count<LIMIT);queue[count++]=t;}
    }
    printf("states=%u checks=%llu admitted=%llu stale=%llu retired=%llu settled=%llu closed=%llu\n",count,(unsigned long long)checks,(unsigned long long)admitted,(unsigned long long)stale,(unsigned long long)retired,(unsigned long long)settled,(unsigned long long)closed);
    assert(count==1971&&checks==145854&&admitted==5464&&stale==104580&&retired==65&&settled==2052&&closed==12216);
    return 0;
}
