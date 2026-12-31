// HOST_ONLY: two-thread C++20 release/acquire handoff, not Atto guest code.
#include <atomic>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <thread>

constexpr std::uint64_t rounds = 50000;
struct Payload { std::uint64_t value = 0; std::uint64_t inverse = ~std::uint64_t{0}; };

int main() {
    Payload payload;
    std::atomic<std::uint64_t> epoch{0};
    auto actor = [&](std::uint64_t parity) {
        for (std::uint64_t k = 0; k < rounds; ++k) {
            const auto expected = 2 * k + parity;
            while (epoch.load(std::memory_order_acquire) != expected)
                std::this_thread::yield();
            if (payload.value != expected || payload.inverse != ~expected) {
                std::fputs("HANDOFF_PAYLOAD_MISMATCH\n", stderr);
                std::abort();
            }
            payload.value = expected + 1;
            payload.inverse = ~(expected + 1);
            epoch.store(expected + 1, std::memory_order_release);
        }
    };
    std::thread a(actor, 0), b(actor, 1);
    a.join(); b.join();
    if (epoch.load(std::memory_order_acquire) != 2 * rounds ||
        payload.value != 2 * rounds || payload.inverse != ~(2 * rounds)) return 1;
    std::printf("HANDOFF_RELEASE_ACQUIRE_PASS transfers=%llu atomic_lock_free=%d\n",
                static_cast<unsigned long long>(2 * rounds), int(epoch.is_lock_free()));
}
