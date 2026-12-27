#include <stdint.h>
#include <stdio.h>
#include <inttypes.h>
extern int64_t atto_pattern_guest_main(void);
int main(int argc,char **argv) {
  if(argc!=2)return 64;
  int64_t value=atto_pattern_guest_main();
  FILE *f=fopen(argv[1],"wb");
  if(!f)return 66;
  int ok=fprintf(f,"%" PRId64 "\n",value)>0;
  int closed=fclose(f);
  return ok&&closed==0&&fflush(stdout)==0?0:67;
}
