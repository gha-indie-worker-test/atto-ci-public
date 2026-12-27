// Run against the actual pinned Forge header. __int128 is an independent
// wide arithmetic oracle on the Linux GCC/Clang qualification toolchains.
#include "atto/checked_i64.hpp"
#include <array>
#include <bit>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <limits>
#include <optional>
using i64=std::int64_t;
using u64=std::uint64_t;
using wide=__int128_t;
constexpr i64 lo=std::numeric_limits<i64>::min();
constexpr i64 hi=std::numeric_limits<i64>::max();
std::uint64_t checks=0;
void compare(std::optional<i64> actual,wide expected,const char* op,i64 a,i64 b){
  ++checks;
  const bool fits=expected>=static_cast<wide>(lo)&&expected<=static_cast<wide>(hi);
  if(actual.has_value()!=fits||(fits&&*actual!=static_cast<i64>(expected))){
    std::fprintf(stderr,"primitive mismatch %s (%lld,%lld)\n",op,static_cast<long long>(a),static_cast<long long>(b));
    std::abort();
  }
}
void pair(i64 a,i64 b){
  using namespace atto::forge;
  compare(checked_add(a,b),static_cast<wide>(a)+b,"add",a,b);
  compare(checked_sub(a,b),static_cast<wide>(a)-b,"sub",a,b);
  compare(checked_mul(a,b),static_cast<wide>(a)*b,"mul",a,b);
  compare(checked_neg(a),-static_cast<wide>(a),"neg",a,b);
}
u64 next(u64& s){
  s^=s<<13;s^=s>>7;s^=s<<17;return s;
}
int main(){
  constexpr std::array<i64,16> edges={lo,lo+1,lo+2,-3037000500LL,-3037000499LL,-2,-1,0,1,2,3037000499LL,3037000500LL,hi/2,hi-2,hi-1,hi};
  for(i64 a:edges)for(i64 b:edges)pair(a,b);
  u64 s=0x9e3779b97f4a7c15ULL;
  for(unsigned i=0;i<65536;++i){
    const i64 a=std::bit_cast<i64>(next(s));
    const i64 b=std::bit_cast<i64>(next(s));
    pair(a,b);
  }
  if(checks!=263168)return 2;
  std::printf("FORGE_CHECKED_PRIMITIVES_PASS checks=%llu pairs=65792\n",static_cast<unsigned long long>(checks));
}
