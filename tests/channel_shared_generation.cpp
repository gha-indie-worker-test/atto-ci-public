// Host reference: one reusable control slot, no guest pointer or allocator ABI.
#include <atomic>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <thread>

class Slot {
public:
    struct Strong { std::uint32_t generation; unsigned bit; };
    struct Lease { std::uint32_t generation; unsigned bit; };
    static constexpr std::uint32_t max_generation = 0x7fffffffu;
private:
    using Word = std::uint64_t;
    static constexpr Word byte = 0xffu;
    static constexpr Word retired = Word{1} << 63;
    std::atomic<Word> state;
    static Word fresh(std::uint32_t g) { return (Word{g} << 32) | 0x101u; }
    static std::uint32_t generation(Word w) { return (w >> 32) & max_generation; }
    static unsigned bits(Word w, unsigned shift) { return (w >> shift) & byte; }
    static bool single(unsigned bit) { return bit && bit <= byte && !(bit & (bit - 1)); }
    unsigned mint(std::uint32_t g, unsigned parent, unsigned shift) {
        auto old = state.load();
        for (;;) {
            if (generation(old) != g || (old & retired) || !bits(old, 0)) return 0;
            if (parent && (!single(parent) || !(bits(old, 0) & parent))) return 0;
            const unsigned free = (~bits(old, shift + 8)) & byte;
            if (!free) return 0;
            const unsigned bit = free & (0u - free);
            const auto next = old | (Word{bit} << shift) | (Word{bit} << (shift + 8));
            if (state.compare_exchange_weak(old, next)) return bit;
        }
    }
    bool release(std::uint32_t g, unsigned bit, unsigned shift) {
        if (!single(bit)) return false;
        auto old = state.load();
        for (;;) {
            if (generation(old) != g || !(bits(old, shift) & bit)) return false;
            const auto next = old & ~(Word{bit} << shift);
            if (state.compare_exchange_weak(old, next)) return true;
        }
    }
public:
    explicit Slot(std::uint32_t g = 1) : state(fresh(g)) { assert(g && g <= max_generation); }
    Strong root() const { return {generation(state.load()), 1}; }
    Strong retain(Strong h) { return {h.generation, h.bit ? mint(h.generation, h.bit, 0) : 0}; }
    Strong upgrade(std::uint32_t g) { return {g, mint(g, 0, 0)}; }
    Lease read(Strong h) { return {h.generation, h.bit ? mint(h.generation, h.bit, 16) : 0}; }
    bool drop(Strong h) { return release(h.generation, h.bit, 0); }
    bool end(Lease h) { return release(h.generation, h.bit, 16); }
    bool revoke(std::uint32_t g) {
        auto old = state.load();
        for (;;) {
            if (generation(old) != g) return false;
            if (state.compare_exchange_weak(old, old | retired)) return true;
        }
    }
    Strong recycle(std::uint32_t g) {
        auto old = state.load();
        for (;;) {
            if (generation(old) != g || g == max_generation || bits(old, 0) || bits(old, 16)) return {0, 0};
            if (state.compare_exchange_weak(old, fresh(g + 1))) return {g + 1, 1};
        }
    }
};

int main() {
    { Slot s; const auto a = s.root(); const auto b = s.retain(a); assert(b.bit);
      assert(s.drop(a)); assert(!s.drop(a)); assert(!s.retain(a).bit); assert(!s.read(a).bit);
      const auto l = s.read(b); assert(l.bit); assert(s.drop(b)); assert(!s.upgrade(a.generation).bit);
      assert(!s.recycle(a.generation).bit); assert(s.end(l)); assert(!s.end(l));
      const auto next = s.recycle(a.generation); assert(next.bit && next.generation == a.generation + 1);
      assert(!s.drop(a)); assert(!s.end(l)); assert(!s.revoke(a.generation)); assert(!s.upgrade(a.generation).bit);
      const auto read = s.read(next); assert(read.bit); assert(s.end(read)); assert(s.drop(next)); }
    { Slot s; const auto a = s.root(); for (int i = 0; i < 7; ++i) { const auto b = s.retain(a); assert(b.bit); assert(s.drop(b)); }
      assert(!s.retain(a).bit); for (int i = 0; i < 8; ++i) { const auto l = s.read(a); assert(l.bit); assert(s.end(l)); }
      assert(!s.read(a).bit); assert(s.drop(a)); assert(s.recycle(a.generation).bit); }
    { Slot s(Slot::max_generation); const auto a = s.root(); assert(s.drop(a)); assert(!s.recycle(a.generation).bit); }
    { Slot s; const auto a = s.root(); const auto l = s.read(a); assert(l.bit); assert(s.revoke(a.generation));
      assert(!s.retain(a).bit); assert(!s.read(a).bit); assert(s.drop(a)); assert(!s.recycle(a.generation).bit);
      assert(s.end(l)); assert(s.recycle(a.generation).bit); }
    // Old generation and stale individual handles must not mutate the new slot.
    for (int i = 0; i < 300; ++i) {
        Slot s; const auto old = s.root(); const auto lease = s.read(old); assert(lease.bit);
        std::atomic<bool> start{false}; Slot::Strong next{0, 0};
        auto wait = [&] { while (!start.load()) std::this_thread::yield(); };
        std::thread a([&] { wait(); assert(s.drop(old)); });
        std::thread b([&] { wait(); assert(s.end(lease)); });
        std::thread c([&] { wait(); next = s.recycle(old.generation); });
        start.store(true); a.join(); b.join(); c.join();
        if (!next.bit) next = s.recycle(old.generation);
        assert(next.bit); assert(!s.drop(old)); assert(!s.end(lease)); assert(!s.revoke(old.generation));
        const auto l = s.read(next); assert(l.bit); assert(s.end(l)); assert(s.drop(next));
    }
    std::puts("PASS: four deterministic scenarios + 300 three-thread reuse trials; HOST_ONLY");
}
