/* Test the exact shared C reference, not compiler code or RTL.
 * Compile with -I pointing to a directory containing the pinned reference. */
/* Renamed original main is never called; only main has implicit return 0. */
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wreturn-type"
#define main shared_reference_main
#include "q15-accumulator-reference.c"
#undef main
#pragma GCC diagnostic pop

static bool oracle_valid(Acc a) {
    __int128 n=a.n, s=a.sum;
    return n>=0 && n<=65536 && s>=n*(-(__int128)32768*32767) && s<=n*((__int128)32768*32768);
}
static bool checked_pair(Acc *a, Acc b) {
    const Acc before=*a;
    const __int128 n=(__int128)a->n+b.n, s=(__int128)a->sum+b.sum;
    const bool expected=oracle_valid(*a)&&oracle_valid(b)&&n<=65536;
    const bool got=combine(a,b);
    require(got==expected,"independent pair admission");
    if(got) require(a->n==n&&a->sum==s&&oracle_valid(*a),"exact wide merge");
    else require(equal(*a,before),"rejected pair stutters");
    return got;
}
static uint64_t triples, accepted;
static void triple(Acc a, Acc b, Acc c) {
    const __int128 n=(__int128)a.n+b.n+c.n, s=(__int128)a.sum+b.sum+c.sum;
    const bool expected=oracle_valid(a)&&oracle_valid(b)&&oracle_valid(c)&&n<=65536;
    Acc left=a,right=b,final=a;
    const bool l=checked_pair(&left,b)&&checked_pair(&left,c);
    const bool r=checked_pair(&right,c)&&checked_pair(&final,right);
    require(l==expected&&r==expected,"both trees match independent triple admission");
    if(expected) {
        require(equal(left,final)&&left.n==n&&left.sum==s,"exact partition associativity");
        ++accepted;
    }
    ++triples;
}
int main(void) {
    Acc values[64]; size_t len=0;
    const int64_t counts[]={0,1,2,32767,32768,65535,65536};
    for(size_t i=0;i<sizeof counts/sizeof *counts;++i) {
        int64_t n=counts[i], low=-INT64_C(1073709056)*n, high=INT64_C(1073741824)*n;
        values[len++]=(Acc){n,0}; values[len++]=(Acc){n,low}; values[len++]=(Acc){n,high};
        values[len++]=(Acc){n,low-1}; values[len++]=(Acc){n,high+1};
    }
    values[len++]=(Acc){-1,0}; values[len++]=(Acc){65537,0};
    values[len++]=(Acc){INT64_MIN,INT64_MAX}; values[len++]=(Acc){INT64_MAX,INT64_MIN};
    values[len++]=(Acc){1,INT64_MIN}; values[len++]=(Acc){1,INT64_MAX};
    for(size_t i=0;i<len;++i) for(size_t j=0;j<len;++j) for(size_t k=0;k<len;++k) triple(values[i],values[j],values[k]);
    /* Real product prefixes, not just numeric-envelope states. */
    const int32_t samples[]={-32768,-32767,-1,0,1,32766,32767};
    Acc chunks[3]={{0,0},{0,0},{0,0}}, serial={0,0};
    for(size_t i=0;i<7;++i) for(size_t j=0;j<7;++j) {
        require(append(&chunks[(i+j)%3],samples[i],samples[j]),"partial append");
        require(append(&serial,samples[i],samples[j]),"serial append");
    }
    triple(chunks[0],chunks[1],chunks[2]);
    require(checked_pair(&chunks[0],chunks[1])&&checked_pair(&chunks[0],chunks[2])&&equal(chunks[0],serial),"real products equal serial reduction");
    printf("Q15_PARTITION_REFERENCE_PASS triples=%" PRIu64 " accepted=%" PRIu64 " checks=%" PRIu64 "\n",triples,accepted,checks);
    return 0;
}
