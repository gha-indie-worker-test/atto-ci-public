#include <stdint.h>
#include <stdio.h>
#include <inttypes.h>
extern int32_t oreslang_scalar_entry(int64_t,int64_t,int64_t,int64_t,int64_t*);
int main(void) {
    const int64_t edge[]={INT64_MIN,INT64_MIN+1,-3037000500LL,-3037000499LL,-2,-1,0,1,2,3037000499LL,3037000500LL,INT64_MAX-1,INT64_MAX};
    const int64_t prior[]={INT64_MIN,73,INT64_MAX};
    unsigned counts[2][4]={{0}};
    for(unsigned i=0;i<13;i++)for(unsigned j=0;j<13;j++)for(unsigned k=0;k<13;k++)for(unsigned l=0;l<13;l++)for(unsigned p=0;p<3;p++) {
        int64_t a=edge[i],b=edge[j],c=edge[k],d=edge[l],out=prior[p],expected=out;
        __int128 product=(__int128)a*b;
        unsigned inner=product<INT64_MIN||product>INT64_MAX;
        __int128 sum=(inner?73:product)+c;
        unsigned route=0; int32_t status=0;
        if(sum<INT64_MIN||sum>INT64_MAX){expected=-91;route=1;}
        else if(d==0){status=2;route=2;}
        else {__int128 q=sum/d;if(q<INT64_MIN||q>INT64_MAX){expected=-91;route=3;}else expected=(int64_t)q;}
        int32_t actual=oreslang_scalar_entry(a,b,c,d,&out);
        if(actual!=status||out!=expected){fprintf(stderr,"mismatch inner=%u route=%u status=%d expected=%d\n",inner,route,actual,status);return 1;}
        counts[inner][route]++;
    }
    printf("NESTED_RECOVERY_PASS calls=85683 inner_ok=%u,%u,%u,%u inner_caught=%u,%u,%u,%u\n",counts[0][0],counts[0][1],counts[0][2],counts[0][3],counts[1][0],counts[1][1],counts[1][2],counts[1][3]);
    return 0;
}
