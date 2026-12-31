// Standalone two-worker C++20 publication reference, not Atto runtime code.
#include <array>
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <thread>

using U = std::uint64_t;
constexpr U rounds = 10000;
constexpr std::size_t lanes = 32;
struct alignas(64) Lane { std::array<U, lanes> data{}; };
struct alignas(64) Receipt { std::atomic<U> epoch{0}; };
std::array<Lane, 2> payload;
std::array<Receipt, 2> done;
std::atomic<U> admitted{0};

static U expected(U epoch, std::size_t worker, std::size_t lane) {
    return epoch * 131 + worker * 67 + lane;
}
static void wait_epoch(std::atomic<U>& flag, U target) {
    U observed = flag.load(std::memory_order_acquire);
    while (observed < target) {
        flag.wait(observed, std::memory_order_acquire);
        observed = flag.load(std::memory_order_acquire);
    }
    if (observed != target) std::abort();
}
static void worker(std::size_t id) {
    for (U epoch = 1; epoch <= rounds; ++epoch) {
        wait_epoch(admitted, epoch);
        for (std::size_t i = 0; i < lanes; ++i) payload[id].data[i] = expected(epoch, id, i);
        done[id].epoch.store(epoch, std::memory_order_release);
        done[id].epoch.notify_one();
    }
}
int main() {
    std::thread a(worker, 0), b(worker, 1);
    U checks = 0;
    for (U epoch = 1; epoch <= rounds; ++epoch) {
        // Previous reads precede release of permission to overwrite payload.
        admitted.store(epoch, std::memory_order_release);
        admitted.notify_all();
        for (auto& receipt : done) wait_epoch(receipt.epoch, epoch);
        // Each worker's non-atomic writes happen-before its receipt acquisition.
        for (std::size_t w = 0; w < payload.size(); ++w)
            for (std::size_t i = 0; i < lanes; ++i) {
                if (payload[w].data[i] != expected(epoch, w, i)) std::abort();
                ++checks;
            }
    }
    a.join(); b.join();
    std::cout << "epochs=" << rounds << " receipts=" << 2 * rounds << " payload_checks=" << checks << '\n';
}
