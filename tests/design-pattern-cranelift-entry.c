#include <stdint.h>
#include <inttypes.h>
#include <stdio.h>
extern int32_t oreslang_scalar_entry(int64_t,int64_t,int64_t,int64_t,int64_t*);
int main(int argc,char **argv) {
    if(argc!=2)return 64;
    int64_t value=INT64_C(1234567);
    int32_t status=oreslang_scalar_entry(0,0,0,0,&value);
    if(status!=0)return 65;
    FILE *f=fopen(argv[1],"wx");
    if(!f)return 66;
    int ok=fprintf(f,"%" PRId64 "\n",value)>0;
    int closed=fclose(f);
    return ok&&closed==0?0:67;
}
