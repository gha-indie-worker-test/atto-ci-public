// HOST_ONLY: real CPU workers, not Atto guest execution or GPU evidence.
#include <array>
#include <cstdlib>
#include <future>
#include <iostream>
#include <mutex>
#include <thread>

static void require(bool ok) { if (!ok) std::abort(); }

class Gate {
    std::mutex mutex;
    std::array<unsigned, 2> ranges{};
    bool retired = false;
    unsigned finalized = 0;
public:
    bool admit(unsigned q, unsigned mask) {
        std::lock_guard lock(mutex);
        if (q >= ranges.size() || mask == 0 || mask > 3 || retired ||
            ranges[q] != 0 || ((ranges[0] | ranges[1]) & mask)) return false;
        ranges[q] = mask;
        return true;
    }
    void retire() { std::lock_guard lock(mutex); retired = true; }
    bool complete(unsigned q) {
        std::lock_guard lock(mutex);
        if (q >= ranges.size() || ranges[q] == 0) return false;
        ranges[q] = 0;
        return true;
    }
    bool finalize() {
        std::lock_guard lock(mutex);
        if (!retired || ranges[0] || ranges[1] || finalized) return false;
        ++finalized;
        return true;
    }
};

int main() {
    constexpr unsigned rounds = 100;
    for (unsigned round = 0; round < rounds; ++round) {
        Gate gate;
        std::array<int, 2> data{};
        std::promise<void> entered0, entered1, release0, release1;
        auto e0 = entered0.get_future(), e1 = entered1.get_future();
        auto r0 = release0.get_future(), r1 = release1.get_future();
        require(gate.admit(0, 1));
        require(!gate.admit(1, 3));
        require(gate.admit(1, 2));
        std::thread t0([&] { entered0.set_value(); r0.wait(); data[0] = 21; });
        std::thread t1([&] { entered1.set_value(); r1.wait(); data[1] = 21; });
        e0.wait(); e1.wait();
        // A retirement/cancellation request cannot discharge physical worker debt.
        gate.retire();
        require(!gate.finalize());
        require(!gate.admit(0, 1));
        release0.set_value(); t0.join();
        require(gate.complete(0));
        require(!gate.complete(0));
        require(!gate.finalize());
        require(!gate.admit(0, 1));
        release1.set_value(); t1.join();
        require(gate.complete(1));
        require(data[0] + data[1] == 42);
        require(gate.finalize());
        require(!gate.finalize());
    }
    std::cout << "HOST_ONLY parallel completion rounds=" << rounds << '\n';
}
