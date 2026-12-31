#include <array>
#include <bit>
#include <cassert>
#include <cstddef>
#include <cstdint>
#include <iostream>
#include <limits>

// Host reference only. Not a backend ABI or a production allocator.
using U32 = std::uint32_t;
using U64 = std::uint64_t;
using I64 = std::int64_t;
struct alignas(8) Word { U32 tag; U32 reserved; U64 payload; };
struct alignas(8) ErrorRecord { U32 code; U32 reserved; U64 identity; };
static_assert(sizeof(Word) == 16 && alignof(Word) == 8);
static_assert(offsetof(Word, payload) == 8 && sizeof(U32) == 4);
static_assert(sizeof(ErrorRecord) == 16);
constexpr U32 none_code = 131073;
constexpr Word some(I64 n) { return {1, 0, std::bit_cast<U64>(n)}; }
constexpr Word none() { return {0, 0, 0}; }
constexpr Word ok(I64 n) { return {0, 0, std::bit_cast<U64>(n)}; }
constexpr Word err(U32 r) { return {1, 0, r}; }
struct Arena {
    // Two preallocated error records, with byte offset zero reserved for null.
    std::array<ErrorRecord, 2> records{};
    U32 used = 0;
    U32 allocate_none() {
        if (used == records.size()) return 0;
        const U32 i = used++;
        records[i] = {none_code, 0, static_cast<U64>(i) + 1};
        return 8 + i * 16;
    }
    U32 charge() const { return used * 16; }
};
struct Output { bool admitted; Word value; };
Output normalize(Word option, Arena& arena) {
    assert(option.reserved == 0 && option.tag <= 1);
    if (option.tag == 1) return {true, {0, 0, option.payload}};
    U32 ref = arena.allocate_none();
    if (!ref) return {false, {0, 0, 0}}; // quota denial, not a successful Result
    return {true, err(ref)};
}
// Nested Result is conceptual tagged storage here, not a compact wire format.
struct Nested { bool is_err; U32 original; Word success; };
Output flatten(Nested input, Arena& arena) {
    if (input.is_err) return {true, err(input.original)};
    return normalize(input.success, arena);
}
struct Preserved { U32 tag; Word payload; };
constexpr Preserved preserve(Word option) { return {0, option}; }
int main() {
    Arena a;
    for (I64 value : {std::numeric_limits<I64>::min(), I64{-1}, I64{0}, I64{42}, std::numeric_limits<I64>::max()}) {
        auto r = normalize(some(value), a);
        assert(r.admitted && r.value.tag == 0 && r.value.payload == ok(value).payload);
        assert(a.charge() == 0);
    }
    auto p = preserve(none());
    assert(p.tag == 0 && p.payload.tag == 0 && a.charge() == 0);
    auto x = normalize(none(), a);
    auto y = flatten({false, 0, none()}, a);
    assert(x.admitted && y.admitted && x.value.tag == 1 && y.value.tag == 1);
    assert(x.value.payload == 8 && y.value.payload == 24 && a.charge() == 32);
    assert(a.records[0].code == none_code && a.records[1].code == none_code);
    assert(a.records[0].identity != a.records[1].identity);
    auto original = flatten({true, 8, none()}, a);
    assert(original.admitted && original.value.payload == x.value.payload && a.charge() == 32);
    auto denied = normalize(none(), a);
    assert(!denied.admitted && a.charge() == 32);
    auto success = normalize(some(42), a);
    assert(success.admitted && success.value.payload == 42 && a.charge() == 32);
    assert(x.value.reserved == 0 && (x.value.payload >> 32) == 0);
    Arena b;
    auto other = normalize(none(), b);
    assert(other.value.payload == x.value.payload); // equal bits, distinct arenas
    std::cout << "PASS inline layout; zero success allocation; fresh error slots; quota denial; equal offsets across arenas\n";
}
