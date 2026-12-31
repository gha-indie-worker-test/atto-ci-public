// HOST_ONLY: bounded atomic metadata and actual fixed-storage object lifetime.
#include <atomic>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <memory>
#include <new>
#include <optional>
#include <thread>

struct Audit {
    std::atomic<unsigned> constructed{0}, destroyed{0};
    std::atomic<bool> pause{false}, entered{false}, resume{false};
};
struct Payload {
    int value;
    Audit& audit;
    Payload(int v, Audit& a) noexcept : value(v), audit(a) { ++audit.constructed; }
    ~Payload() noexcept {
        audit.entered = true;
        if (audit.pause) while (!audit.resume) audit.resume.wait(false);
        ++audit.destroyed;
    }
};
class Slot {
    using Word = std::uint64_t;
    static constexpr Word byte = 255, gen_mask = (Word{1} << 30) - 1;
    static constexpr Word constructing = Word{1} << 62, live = Word{2} << 62,
                          destroying = Word{3} << 62, phase_mask = destroying;
    std::atomic<Word> state{0};
    alignas(Payload) unsigned char storage[sizeof(Payload)];
    static Word gen(Word w) { return (w >> 32) & gen_mask; }
    static unsigned bits(Word w, unsigned shift) { return (w >> shift) & byte; }
    static bool single(unsigned x) { return x && x <= byte && !(x & (x - 1)); }
    Payload* object() { return std::launder(reinterpret_cast<Payload*>(storage)); }
public:
    struct Strong { const Slot* slot; Word generation; unsigned id; };
    struct Lease { const Slot* slot; Word generation; unsigned id; };
private:
    template<class H> bool valid(H h, Word w, unsigned shift) const {
        return h.slot == this && h.generation == gen(w) && (w & phase_mask) == live &&
               single(h.id) && (bits(w, shift) & h.id);
    }
    unsigned mint(Strong h, unsigned shift) {
        auto old = state.load();
        for (;;) {
            if (!valid(h, old, 0)) return 0;
            const unsigned free = (~bits(old, shift + 8)) & byte;
            if (!free) return 0;
            const unsigned id = free & (0u - free);
            const auto next = old | (Word{id} << shift) | (Word{id} << (shift + 8));
            if (state.compare_exchange_weak(old, next)) return id;
        }
    }
    template<class H> bool release(H h, unsigned shift) {
        auto old = state.load();
        for (;;) {
            if (!valid(h, old, shift)) return false;
            auto next = old & ~(Word{h.id} << shift);
            const bool last = !bits(next, 0) && !bits(next, 16);
            if (last) next = (gen(old) << 32) | destroying;
            if (!state.compare_exchange_weak(old, next)) continue;
            if (last) {
                std::destroy_at(object());
                state.store(h.generation << 32); // publish EMPTY after destruction
            }
            return true;
        }
    }
public:
    ~Slot() { assert(!(state.load() & phase_mask)); }
    std::optional<Strong> emplace(int value, Audit& audit) {
        auto old = state.load();
        for (;;) {
            if ((old & phase_mask) || gen(old) == gen_mask) return {};
            const auto g = gen(old) + 1;
            if (!state.compare_exchange_weak(old, (g << 32) | constructing)) continue;
            std::construct_at(reinterpret_cast<Payload*>(storage), value, audit);
            state.store((g << 32) | live | 0x101u);
            return Strong{this, g, 1};
        }
    }
    std::optional<Strong> retain(Strong h) {
        const auto id = mint(h, 0);
        if (!id) return {};
        return Strong{this, h.generation, id};
    }
    std::optional<Lease> begin(Strong h) {
        const auto id = mint(h, 16);
        if (!id) return {};
        return Lease{this, h.generation, id};
    }
    // Affine lease contract: caller must not concurrently end this same lease.
    // Distinct owners/leases may release concurrently; control slot outlives all tokens.
    std::optional<int> read(Lease h) {
        if (!valid(h, state.load(), 16)) return {};
        return object()->value;
    }
    bool drop(Strong h) { return release(h, 0); }
    bool end(Lease h) { return release(h, 16); }
};
int main() {
    { Audit a; Slot s, other; auto h = s.emplace(42, a).value();
      auto h2 = s.retain(h).value(); auto r = s.begin(h2).value();
      assert(!other.drop(h)); assert(!other.read(r));
      assert(s.drop(h)); assert(!s.drop(h)); assert(s.drop(h2));
      assert(!s.retain(h2)); assert(s.read(r) == 42); assert(!s.emplace(7, a));
      assert(s.end(r)); assert(a.destroyed == 1); assert(!s.end(r));
      auto next = s.emplace(7, a).value(); assert(!s.drop(h2)); assert(!s.read(r));
      assert(s.drop(next)); assert(a.constructed == 2 && a.destroyed == 2); }
    { Audit a; Slot s; auto h = s.emplace(42, a).value(); a.pause = true;
      std::thread d([&]{ assert(s.drop(h)); });
      while (!a.entered) std::this_thread::yield();
      assert(!s.emplace(7, a)); assert(!s.retain(h)); assert(!s.begin(h));
      assert(!s.drop(h)); assert(a.destroyed == 0);
      a.resume = true; a.resume.notify_all(); d.join();
      auto next = s.emplace(7, a).value(); assert(s.drop(next));
      assert(a.constructed == 2 && a.destroyed == 2); }
    { Audit a; Slot s; auto h = s.emplace(42, a).value();
      for (int i=0; i<7; ++i) { auto x=s.retain(h).value(); assert(s.drop(x)); }
      assert(!s.retain(h));
      for (int i=0; i<8; ++i) { auto x=s.begin(h).value(); assert(s.end(x)); }
      assert(!s.begin(h)); assert(s.drop(h)); assert(a.destroyed == 1); }
    for (int i=0; i<300; ++i) {
        Audit a; Slot s; auto h=s.emplace(i,a).value(); auto r=s.begin(h).value();
        std::atomic<bool> go{false}; std::optional<Slot::Strong> next;
        auto wait=[&]{ while (!go) std::this_thread::yield(); };
        std::thread owner([&]{ wait(); assert(s.drop(h)); });
        std::thread reader([&]{ wait(); assert(s.read(r)==i); assert(s.end(r)); });
        std::thread recycler([&]{ wait(); next=s.emplace(i+1,a); });
        go=true; owner.join(); reader.join(); recycler.join();
        assert(a.destroyed==1); if (!next) next=s.emplace(i+1,a);
        assert(next); assert(!s.drop(h)); assert(!s.end(r)); assert(s.drop(*next));
        assert(a.constructed==2 && a.destroyed==2);
    }
    std::puts("PASS: 3 deterministic scenarios + 300 three-thread trials; HOST_ONLY");
}
