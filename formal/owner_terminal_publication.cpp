// HOST_ONLY: one-shot receipt publication, not production scheduler integration.
#include <array>
#include <atomic>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <limits>
#include <thread>

struct Receipt {
    std::uint64_t accepted, successful, failed, abandoned, code, owner;
};
static bool valid(const Receipt& r) noexcept {
    return r.owner != 0 && r.successful <= r.accepted &&
        r.failed <= r.accepted - r.successful &&
        r.abandoned == r.accepted - r.successful - r.failed &&
        (r.code == 0 || r.failed != 0);
}
class Publication {
    enum : unsigned { empty, writing, published };
    std::atomic<unsigned> state{empty};
    Receipt value{};
public:
    // The trusted caller supplies physical quiescence; this class cannot prove it.
    bool publish(bool quiescent, const Receipt& r) noexcept {
        if (!quiescent || !valid(r)) return false;
        unsigned expected = empty;
        if (!state.compare_exchange_strong(expected, writing,
                std::memory_order_relaxed, std::memory_order_relaxed)) return false;
        value = r;
        state.store(published, std::memory_order_release);
        return true;
    }
    bool read(Receipt& out) const noexcept {
        if (state.load(std::memory_order_acquire) != published) return false;
        out = value;
        return true;
    }
};
static void check(bool yes) { if (!yes) std::abort(); }
static bool same(const Receipt& a, const Receipt& b) {
    return a.accepted == b.accepted && a.successful == b.successful &&
        a.failed == b.failed && a.abandoned == b.abandoned &&
        a.code == b.code && a.owner == b.owner;
}
int main() {
    constexpr unsigned rounds = 512, producers = 4, readers = 2;
    constexpr auto max = std::numeric_limits<std::uint64_t>::max();
    for (unsigned round = 0; round < rounds; ++round) {
        Publication p;
        Receipt sentinel{9,8,7,6,5,4}, out = sentinel;
        check(!p.read(out) && same(out, sentinel));
        check(!p.publish(false, Receipt{1,1,0,0,0,1}));
        check(!p.publish(true, Receipt{1,1,1,0,0,1}));
        check(!p.publish(true, Receipt{1,1,0,0,1,1}));
        check(!p.read(out) && same(out, sentinel));
        std::array<Receipt, producers> inputs{};
        std::array<bool, producers> wins{};
        std::array<Receipt, readers> observed{};
        std::array<std::thread, producers> writers;
        std::array<std::thread, readers> watchers;
        std::atomic<bool> start{false};
        for (unsigned i = 0; i < producers; ++i) {
            inputs[i] = Receipt{max, max-i-1, 1, i, i+1, i+1};
            writers[i] = std::thread([&,i] {
                while (!start.load(std::memory_order_acquire)) std::this_thread::yield();
                wins[i] = p.publish(true, inputs[i]);
            });
        }
        for (unsigned i = 0; i < readers; ++i) {
            watchers[i] = std::thread([&,i] {
                while (!start.load(std::memory_order_acquire)) std::this_thread::yield();
                Receipt r{};
                while (!p.read(r)) std::this_thread::yield();
                observed[i] = r;
                for (unsigned j = 0; j < 32; ++j) {
                    Receipt again{};
                    check(p.read(again) && same(r, again));
                }
            });
        }
        start.store(true, std::memory_order_release);
        for (auto& t : writers) t.join();
        for (auto& t : watchers) t.join();
        unsigned count = 0, winner = 0;
        for (unsigned i = 0; i < producers; ++i) if (wins[i]) { ++count; winner=i; }
        check(count == 1);
        for (const auto& r : observed) check(same(r, inputs[winner]));
        for (const auto& r : inputs) check(!p.publish(true,r));
        check(p.read(out) && same(out, inputs[winner]));
    }
    std::printf("TERMINAL_PUBLICATION_PASS rounds=%u contenders=%u readers=%u stable_reads=%u late_denials=%u\n",
        rounds, rounds*producers, rounds*readers, rounds*readers*32, rounds*producers);
}
