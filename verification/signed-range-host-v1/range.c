#include <stdint.h>
#include <stdio.h>
#include <inttypes.h>
int main(void){int64_t x,l,h;unsigned long n=0,m1=0,m2=0,m3=0;int e;while(scanf("%" SCNd64 " %" SCNd64 " %" SCNd64 " %d",&x,&l,&h,&e)==4){uint64_t d=(uint64_t)x-(uint64_t)l,s=(uint64_t)h-(uint64_t)l;int a=l<=h&&d<=s,b=((uint64_t)l^UINT64_C(0x8000000000000000))<=((uint64_t)x^UINT64_C(0x8000000000000000))&&((uint64_t)x^UINT64_C(0x8000000000000000))<=((uint64_t)h^UINT64_C(0x8000000000000000));if(a!=e||b!=e)return 1;m1+=(d<=s)!=e;m2+=(l<=h&&d<s)!=e;m3+=((uint64_t)l<=(uint64_t)x&&(uint64_t)x<=(uint64_t)h)!=e;n++;}printf("cases=%lu mutation_missing_guard=%lu mutation_exclusive=%lu mutation_unsigned=%lu\n",n,m1,m2,m3);return !(n&&m1&&m2&&m3);}
