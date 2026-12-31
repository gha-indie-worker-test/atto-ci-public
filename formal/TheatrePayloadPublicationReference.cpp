// Host-only single-producer/single-consumer publication and reclamation witness.
#include <array>
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <thread>
struct Slot {
    enum Phase : unsigned { empty, writing, ready, reading };
    std::atomic<unsigned> phase{empty};
    std::array<std::uint64_t, 8> payload{};
};
void require(bool ok) { if (!ok) std::abort(); }
std::uint64_t value(std::uint64_t epoch, unsigned index) {
    return epoch * 0x9e3779b97f4a7c15ULL ^ (std::uint64_t(index) << 32);
}
void claim(Slot& s, unsigned from, unsigned to) {
    for (;;) {
        unsigned expected = from;
        if (s.phase.compare_exchange_weak(expected, to, std::memory_order_acquire,
                                          std::memory_order_relaxed)) return;
        std::this_thread::yield();
    }
}
int main() {
    constexpr unsigned rounds = 100000;
    Slot s;
    std::jthread writer([&] {
        for (unsigned e = 1; e <= rounds; ++e) {
            claim(s, Slot::empty, Slot::writing);
            for (unsigned i = 0; i < s.payload.size(); ++i) s.payload[i] = value(e, i);
            s.phase.store(Slot::ready, std::memory_order_release);
        }
    });
    std::jthread reader([&] {
        for (unsigned e = 1; e <= rounds; ++e) {
            claim(s, Slot::ready, Slot::reading);
            for (unsigned i = 0; i < s.payload.size(); ++i) require(s.payload[i] == value(e, i));
            // Payload remains pinned until all reads complete.
            s.phase.store(Slot::empty, std::memory_order_release);
        }
    });
    writer.join(); reader.join();
    require(s.phase.load(std::memory_order_acquire) == Slot::empty);
    std::cout << "publications=" << rounds << " payload_words_checked=" << rounds * 8
              << " final_empty=1\n";
}
