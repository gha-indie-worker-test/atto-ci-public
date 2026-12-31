/* Freestanding nested recovery oracle, independent of compiler intrinsics. */
#include <stdint.h>
extern int32_t oreslang_scalar_entry(int64_t,int64_t,int64_t,int64_t,int64_t*);
static uint64_t magnitude(int64_t x){return x<0?UINT64_C(0)-(uint64_t)x:(uint64_t)x;}
static int mul_overflow(int64_t a,int64_t b){
    uint64_t x=magnitude(a),y=magnitude(b);
    uint64_t limit=((a<0)!=(b<0))?UINT64_C(9223372036854775808):(uint64_t)INT64_MAX;
    return y!=0&&x>limit/y;
}
static int add_overflow(int64_t a,int64_t b){
    return (b>0&&a>INT64_MAX-b)||(b<0&&a<INT64_MIN-b);
}
int32_t verify(void){
    static const int64_t edge[]={INT64_MIN,INT64_MIN+1,-3037000500LL,-3037000499LL,-2,-1,0,1,2,3037000499LL,3037000500LL,INT64_MAX-1,INT64_MAX};
    static const int64_t prior[]={INT64_MIN,73,INT64_MAX};
    unsigned count[2][4]={{0}};
    for(unsigned i=0;i<13;i++)for(unsigned j=0;j<13;j++)
    for(unsigned k=0;k<13;k++)for(unsigned l=0;l<13;l++)for(unsigned p=0;p<3;p++){
        int64_t a=edge[i],b=edge[j],c=edge[k],d=edge[l],out=prior[p],expected=out;
        unsigned inner=mul_overflow(a,b),route=0;
        int64_t value=inner?73:a*b;
        int32_t status=0;
        if(add_overflow(value,c)){expected=-91;route=1;}
        else{
            int64_t sum=value+c;
            if(!d){status=2;route=2;}
            else if(sum==INT64_MIN&&d==-1){expected=-91;route=3;}
            else expected=sum/d;
        }
        if(oreslang_scalar_entry(a,b,c,d,&out)!=status||out!=expected)return -1;
        count[inner][route]++;
    }
    if(count[0][0]!=38811||count[0][1]!=8034||count[0][2]!=3243||count[0][3]!=105||
       count[1][0]!=27720||count[1][1]!=5460||count[1][2]!=2310||count[1][3]!=0)return -2;
    return 85683;
}
