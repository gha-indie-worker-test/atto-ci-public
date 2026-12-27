#include <array>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <limits>

using I = std::int64_t;
constexpr I lo = std::numeric_limits<I>::min();
constexpr I hi = std::numeric_limits<I>::max();
struct Outcome {
    I value;
    unsigned calls;
    unsigned failure;
    bool operator==(const Outcome&) const = default;
};
// Reference only: explicit checked arithmetic, no CLR or Atto compiler involved.
Outcome checked(I a, I b, I c, I fallback, unsigned mutant = 0) {
    if (a == lo) return {fallback, mutant == 1 ? 2u : 1u, 1};
    I x = a < 0 ? -a : a;
    if (b == lo) return {mutant == 2 ? x : fallback, 2, 2};
    I y = b < 0 ? -b : b;
    I m = y < c ? y : c;
    I result = x > m ? x : m;
    return {mutant == 3 ? m : result, 4, 0};
}
Outcome oracle(I a, I b, I c, I fallback) {
    auto magnitude = [](I x) { __int128 w = x; return w < 0 ? -w : w; };
    auto x = magnitude(a), y = magnitude(b);
    if (x > hi) return {fallback, 1, 1};
    if (y > hi) return {fallback, 2, 2};
    auto m = y <= c ? y : static_cast<__int128>(c);
    return {static_cast<I>(x >= m ? x : m), 4, 0};
}
std::uint64_t random_word(std::uint64_t& s) {
    s ^= s << 13; s ^= s >> 7; s ^= s << 17; return s;
}
I signed_word(std::uint64_t x) {
    // Avoid implementation-defined conversion of a large unsigned word.
    return x <= static_cast<std::uint64_t>(hi) ? static_cast<I>(x)
        : lo + static_cast<I>(x - (UINT64_C(1) << 63));
}
int main() {
    constexpr std::array<I, 9> edges{lo, lo+1, -42, -1, 0, 1, 42, hi-1, hi};
    unsigned total=0, success=0, first=0, second=0;
    std::array<unsigned,3> detected{};
    auto test = [&](I a,I b,I c,I fallback) {
        auto expect=oracle(a,b,c,fallback);
        if (!(checked(a,b,c,fallback)==expect)) std::abort();
        ++total; if (expect.failure==1) ++first; else if (expect.failure==2) ++second; else ++success;
        for (unsigned m=1;m<=3;++m) if (!(checked(a,b,c,fallback,m)==expect)) ++detected[m-1];
    };
    for (I a:edges) for (I b:edges) for (I c:edges) test(a,b,c,-17);
    if (total!=729 || success!=576 || first!=81 || second!=72) return 1;
    std::cout << "BOUNDARY cases=" << total << " success=" << success << " first=" << first << " second=" << second << '\n';
    std::uint64_t seed=UINT64_C(0x78563412abcde123);
    for (unsigned i=0;i<100000;++i) {
        I a=signed_word(random_word(seed)), b=signed_word(random_word(seed));
        I c=signed_word(random_word(seed)), fallback=signed_word(random_word(seed));
        if (i%7==0) a=lo;
        if (i%11==0) b=lo;
        test(a,b,c,fallback);
    }
    if (total!=100729 || detected[0]==0 || detected[1]==0 || detected[2]==0) return 1;
    std::cout << "TOTAL cases=" << total << " success=" << success << " first=" << first << " second=" << second << '\n';
    std::cout << "MUTANTS detected=" << detected[0] << ',' << detected[1] << ',' << detected[2] << '\n';
}
