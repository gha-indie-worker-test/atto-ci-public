#include <algorithm>
#include <array>
#include <bit>
#include <cmath>
#include <cstdint>
#include <iostream>
#include <limits>
#include <random>
#include <stdexcept>
#include <vector>

template<class U> constexpr U sign = U(1) << (sizeof(U)*8-1);
template<class U> constexpr U exp_mask = sizeof(U)==4 ? U(0x7f800000) : U(0x7ff0000000000000ULL);
template<class U> constexpr bool nan_bits(U x) {
    return (x & exp_mask<U>) == exp_mask<U> && (x & ~(sign<U>|exp_mask<U>)) != 0;
}
template<class U> constexpr U key(U x) {
    if (nan_bits(x)) return std::numeric_limits<U>::max();
    return (x & sign<U>) ? U(~x) : U(x ^ sign<U>);
}
void require(bool b) { if (!b) throw std::runtime_error("ordering invariant failed"); }
template<class U, class F> bool oracle_less(U a, U b) {
    F x=std::bit_cast<F>(a), y=std::bit_cast<F>(b);
    if (std::isnan(x)) return false;
    if (std::isnan(y)) return true;
    if (x==0 && y==0) return std::signbit(x) && !std::signbit(y);
    return x<y;
}
template<class U, class F> void qualify() {
    static_assert(std::numeric_limits<F>::is_iec559);
    const U s=sign<U>, e=exp_mask<U>, m=std::numeric_limits<U>::max();
    const std::array<U,16> edge{0,s,1,U(s|1),U(e-1),U(s|U(e-1)),e,U(s|e),U(e|1),U(s|e|1),m,U(m^s),U(e/2),U(s|U(e/2)),U(e-2),U(s|U(e-2))};
    std::uint64_t checks=0;
    auto compare=[&](U a,U b){ require((key(a)<key(b))==oracle_less<U,F>(a,b)); ++checks; };
    for(U a:edge) for(U b:edge) compare(a,b);
    std::mt19937_64 rng(0x4154544f);
    for(unsigned i=0;i<200000;++i){ U a=U(rng()), b=U(rng()); compare(a,b); compare(b,a); compare(a,a); }
    std::array<unsigned,6> perm{0,1,2,3,4,5};
    const std::array<U,6> values{U(e|1),s,0,U(s|e|1),e,0};
    unsigned permutations=0;
    do {
        for(bool descending:{false,true}) {
            auto actual=perm;
            std::stable_sort(actual.begin(),actual.end(),[&](auto a,auto b){return descending ? key(values[b])<key(values[a]) : key(values[a])<key(values[b]);});
            auto expected=perm;
            // Independent insertion oracle uses floating classification/comparison, not integer keys.
            for(unsigned i=1;i<expected.size();++i){auto v=expected[i];unsigned j=i;while(j>0 && (descending ? oracle_less<U,F>(values[expected[j-1]],values[v]) : oracle_less<U,F>(values[v],values[expected[j-1]]))){expected[j]=expected[j-1];--j;}expected[j]=v;}
            require(actual==expected);
            auto inventory=actual;std::sort(inventory.begin(),inventory.end());require((inventory==std::array<unsigned,6>{0,1,2,3,4,5}));
            ++permutations;
        }
    } while(std::next_permutation(perm.begin(),perm.end()));
    std::cout<<sizeof(U)*8<<"-bit comparisons="<<checks<<" stable-permutations="<<permutations<<'\n';
}
int main(){qualify<std::uint32_t,float>();qualify<std::uint64_t,double>();}
