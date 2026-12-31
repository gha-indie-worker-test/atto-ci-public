// Host-only native reference: one non-reusable slot; no guest ABI or allocator proof.
#include <atomic>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <thread>

class Ledger {
    // One CAS linearizes strong owners, active readers and final reclamation.
    static constexpr std::uint32_t mask = 0xffu;
    static constexpr std::uint32_t reader = 0x100u;
    static constexpr std::uint32_t retired = 0x10000u;
    static constexpr std::uint32_t reclaimed = 0x20000u;
    std::atomic<std::uint32_t> state{1};
    std::atomic<unsigned> finalizations{0};

    bool add(std::uint32_t increment, unsigned shift) {
        auto old = state.load();
        for (;;) {
            if ((old & mask) == 0 || (old & retired) ||
                ((old >> shift) & mask) == mask) return false;
            if (state.compare_exchange_weak(old, old + increment)) return true;
        }
    }
    bool release(std::uint32_t decrement, unsigned shift) {
        auto old = state.load();
        for (;;) {
            if (((old >> shift) & mask) == 0) return false;
            auto next = old - decrement;
            const bool last = (next & 0xffffu) == 0;
            if (last) next |= reclaimed;
            if (state.compare_exchange_weak(old, next)) {
                if (last) finalizations.fetch_add(1);
                return true;
            }
        }
    }
public:
    // Caller must own a valid handle or hold a trusted weak slot identity.
    // This ledger alone cannot authenticate individual handles or reused slots.
    bool retain() { return add(1, 0); }
    bool weak_upgrade() { return retain(); }
    bool begin_read() { return add(reader, 8); }
    bool drop_strong() { return release(1, 0); }
    bool end_read() { return release(reader, 8); }
    void revoke() { state.fetch_or(retired); }
    unsigned strong() const { return state.load() & mask; }
    unsigned readers() const { return (state.load() >> 8) & mask; }
    bool is_reclaimed() const { return (state.load() & reclaimed) != 0; }
    unsigned finalized() const { return finalizations.load(); }
};

int main() {
    // Independent send retains outlive original source; queue-to-receiver is a move.
    { Ledger x; assert(x.retain()); assert(x.retain()); assert(x.drop_strong());
      assert(x.strong() == 2); assert(x.begin_read()); assert(x.drop_strong());
      assert(x.drop_strong()); assert(!x.is_reclaimed()); assert(!x.weak_upgrade());
      assert(!x.begin_read()); assert(x.end_read()); assert(x.is_reclaimed());
      assert(x.finalized() == 1); assert(!x.drop_strong()); assert(!x.end_read()); }
    // Reference and lease limits fail closed without count wraparound.
    { Ledger x; for (int i = 1; i < 255; ++i) assert(x.retain());
      assert(!x.retain()); assert(x.strong() == 255);
      for (int i = 0; i < 255; ++i) assert(x.begin_read());
      assert(!x.begin_read()); assert(x.readers() == 255);
      for (int i = 0; i < 255; ++i) assert(x.drop_strong());
      assert(!x.is_reclaimed()); for (int i = 0; i < 255; ++i) assert(x.end_read());
      assert(x.finalized() == 1); }
    // Explicit revocation blocks new access but does not invalidate an active lease.
    { Ledger x; assert(x.retain()); assert(x.begin_read()); x.revoke();
      assert(!x.retain()); assert(!x.begin_read()); assert(!x.weak_upgrade());
      assert(x.drop_strong()); assert(x.drop_strong()); assert(!x.is_reclaimed());
      assert(x.end_read()); assert(x.finalized() == 1); }
    // Race a final strong release, active reader release and weak upgrade.
    // The control block is intentionally kept alive for the entire race.
    for (int i = 0; i < 500; ++i) {
        Ledger x; assert(x.begin_read());
        std::atomic<bool> start{false};
        auto wait = [&] { while (!start.load()) std::this_thread::yield(); };
        std::thread a([&] { wait(); assert(x.drop_strong()); });
        std::thread b([&] { wait(); assert(x.end_read()); });
        std::thread c([&] { wait(); if (x.weak_upgrade()) assert(x.drop_strong()); });
        start.store(true); a.join(); b.join(); c.join();
        assert(x.strong() == 0); assert(x.readers() == 0);
        assert(x.is_reclaimed()); assert(x.finalized() == 1); assert(!x.weak_upgrade());
    }
    std::puts("PASS: 3 deterministic scenarios + 500 three-thread schedules; HOST_ONLY");
}
