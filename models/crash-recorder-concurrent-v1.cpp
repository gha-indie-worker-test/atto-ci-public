// Host-only append-only reference. Snapshot is per-slot, not globally atomic.
#include <array>
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <cstdio>
#include <thread>
struct Entry { std::uint64_t actor, generation, value; };
enum class State : unsigned { empty, writing, published };
template<std::size_t N> class Recorder {
    struct Slot { std::atomic<State> state{State::empty}; Entry data{}; };
    std::array<Slot, N> slots{};
public:
    static_assert(std::atomic<State>::is_always_lock_free);
    template<class Hook> bool record(std::size_t i, Entry e, Hook before_publish) noexcept {
        if (i >= N) return false;
        auto expected = State::empty;
        auto& s = slots[i];
        if (!s.state.compare_exchange_strong(expected, State::writing, std::memory_order_relaxed)) return false;
        s.data = e;
        before_publish(); // Test seam only; production must not call arbitrary code.
        s.state.store(State::published, std::memory_order_release);
        return true;
    }
    bool read(std::size_t i, Entry& out) const noexcept {
        if (i >= N || slots[i].state.load(std::memory_order_acquire) != State::published) return false;
        out = slots[i].data; // Immutable after release; no reuse permitted.
        return true;
    }
};
static void require(bool b) { if (!b) std::abort(); }
int main() {
    unsigned checks = 0;
    for (unsigned round = 0; round < 256; ++round) {
        Recorder<3> r;
        std::atomic<bool> paused{false}, resume{false};
        std::thread writer([&] { require(r.record(0, {1,2,round}, [&]() noexcept {
            paused.store(true, std::memory_order_release);
            while (!resume.load(std::memory_order_acquire)) std::this_thread::yield();
        })); });
        while (!paused.load(std::memory_order_acquire)) std::this_thread::yield();
        Entry out{9,9,9};
        require(!r.read(0,out) && out.actor == 9 && out.generation == 9 && out.value == 9); ++checks;
        require(!r.record(0,{8,8,8},[]() noexcept {})); ++checks;
        require(r.record(1,{3,4,round},[]() noexcept {})); ++checks;
        require(r.read(1,out) && out.actor == 3 && out.generation == 4 && out.value == round); ++checks;
        require(!r.read(2,out) && !r.read(3,out)); ++checks;
        resume.store(true,std::memory_order_release); writer.join();
        require(r.read(0,out) && out.actor == 1 && out.generation == 2 && out.value == round); ++checks;
        require(!r.record(1,{8,8,8},[]() noexcept {})); ++checks;
        require(r.read(1,out) && out.actor == 3 && out.generation == 4 && out.value == round); ++checks;
    }
    std::printf("%u main-thread checks; 256 writer checks passed\n", checks);
}
