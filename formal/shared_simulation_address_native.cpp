// Standalone unsigned arithmetic reference, not a compiler runtime.
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <limits>
#include <random>
#include <array>
using U = std::uint64_t;
using W = unsigned __int128;
constexpr U max = std::numeric_limits<U>::max();
struct Args { U base, capacity, offset, count, stride, width; };
struct Result { bool ok; U lo, hi; bool operator==(const Result&) const = default; };
Result checked(Args a) {
    if (a.capacity > max-a.base || a.offset > a.capacity || !a.width ||
        a.stride < a.width || !a.count) return {};
    const U remaining = a.capacity-a.offset;
    if (a.width > remaining || a.count-1 > (remaining-a.width)/a.stride) return {};
    const U lo=a.base+a.offset;
    return {true,lo,lo+(a.count-1)*a.stride+a.width};
}
Result oracle(Args a) {
    const W end=W(a.base)+a.capacity;
    if (end>max || a.offset>a.capacity || !a.width || a.stride<a.width || !a.count) return {};
    const W lo=W(a.base)+a.offset;
    // Product fits u128. Check against remaining capacity before adding,
    // so even the oracle cannot overflow its widened intermediate sum.
    const W product=W(a.count-1)*a.stride;
    if (lo>end || product>end-lo || a.width>end-lo-product) return {};
    return {true,U(lo),U(lo+product+a.width)};
}
int main() {
    std::mt19937_64 rng(0xA770);
    U accepted=0, rejected=0;
    auto verify=[&](Args a){
        auto r=checked(a); if (!(r==oracle(a))) std::abort();
        if(r.ok) ++accepted; else ++rejected;
    };
    const std::array<U,9> boundaries{0,1,2,3,4,max/2,max-2,max-1,max};
    for(U b:boundaries) for(U c:boundaries) for(U o:boundaries)
    for(U n:boundaries) for(U s:boundaries) for(U w:boundaries) verify({b,c,o,n,s,w});
    for(int i=0;i<1000000;++i){
        if(i%2==0) verify({rng(),rng(),rng(),rng(),rng(),rng()});
        else { U b=rng(), c=b? rng()%(max-b+1ULL):rng();
            U o=c? rng()%c:0; verify({b,c,o,rng()%32+1,rng()%256+1,rng()%128+1}); }
    }
    std::cout<<"accepted="<<accepted<<" rejected="<<rejected<<" total="<<accepted+rejected<<'\n';
}
