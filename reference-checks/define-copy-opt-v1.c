/* Independent executable schedule model, not the Rust compiler. */
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#define N 6
static int run(const int *map, int reverse, int cap, int mutant, uint64_t *out, int *saves){
  int pending[N], uses[N]={0}; uint64_t v[N]; int remaining=0;
  for(int i=0;i<N;i++){v[i]=UINT64_C(0xfedcba9876543210) ^ ((uint64_t)i*UINT64_C(0x123456789abcdef));pending[i]=map[i]==i?-1:map[i]; if(pending[i]>=0){uses[pending[i]]++;remaining++;}}
  *saves=0;
  while(remaining){
    int d=-1;
    for(int j=0;j<N;j++){int i=reverse?N-1-j:j;if(pending[i]>=0 && (mutant==1 || uses[i]==0)){d=i;break;}}
    if(d>=0){int s=pending[d];v[d]=v[s];pending[d]=-1;uses[s]--;remaining--;continue;}
    if(!cap)return 0;
    for(int j=0;j<N;j++){int i=reverse?N-1-j:j;if(pending[i]>=0){d=i;break;}}
    uint64_t tmp=v[d];int pivot=d;(*saves)++;
    do {int s=pending[d];assert(s>=0);pending[d]=-1;remaining--;uses[s]--;v[d]=(s==pivot && mutant!=2)?tmp:v[s];d=s;}while(d!=pivot);
  }
  memcpy(out,v,sizeof v);return 1;
}
int main(void){unsigned cases=0,cycles=0,acyclic=0,naive=0,no_save=0,max_saves=0;
 for(int c=0;c<117649;c++){int n=c,map[N];uint64_t old[N],want[N],out[N];for(int i=0;i<N;i++){map[i]=n%7-1;n/=7;old[i]=UINT64_C(0xfedcba9876543210)^((uint64_t)i*UINT64_C(0x123456789abcdef));}for(int i=0;i<N;i++)want[i]=map[i]<0?old[i]:old[map[i]];
 for(int rev=0;rev<2;rev++){int s=0,t=0;assert(run(map,rev,1,0,out,&s));assert(!memcmp(want,out,sizeof out));int ok=run(map,rev,0,0,out,&t);assert(ok==(s==0));if(ok)assert(!memcmp(want,out,sizeof out));if(s){cycles++;if((unsigned)s>max_saves)max_saves=s;}else acyclic++;assert(run(map,rev,1,1,out,&t));naive+=memcmp(want,out,sizeof out)!=0;assert(run(map,rev,1,2,out,&t));no_save+=memcmp(want,out,sizeof out)!=0;cases++;}}
 assert(naive&&no_save);printf("cases=%u acyclic=%u cyclic=%u max_cycle_saves=%u naive_defects=%u no_snapshot_defects=%u\n",cases,acyclic,cycles,max_saves,naive,no_save);return 0;}
