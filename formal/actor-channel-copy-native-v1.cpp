// Host reference, not a production allocator or Atto guest test.
// c++ -std=c++17 -pthread -Wall -Wextra -Werror -O1 -g \
//   -fsanitize=address,undefined actor-channel-copy-native-v1.cpp -o /tmp/channel-test
#include <atomic>
#include <cassert>
#include <cstdint>
#include <deque>
#include <iostream>
#include <memory>
#include <mutex>
#include <thread>
#include <vector>

struct Payload {
    std::vector<int> values;
};
enum class Write { accepted, full, closed, stale };
class Channel {
    std::mutex mu;
    std::deque<std::unique_ptr<Payload>> data;
    std::deque<unsigned> control;
    bool closed = false;
    std::uint64_t epoch = 1;
    static constexpr std::size_t capacity = 2;
public:
    // Synchronous bounded host reference. Source must be valid and immutable
    // throughout the call. Production code requires checked copy plans/quotas.
    Write send(const Payload& source, std::uint64_t expected) {
        std::lock_guard<std::mutex> lock(mu);
        if (expected != epoch) return Write::stale;
        if (closed) return Write::closed;
        if (data.size() == capacity) return Write::full;
        // Fresh allocation, RAII rolls back if copying or enqueue throws.
        auto copy = std::make_unique<Payload>(source);
        data.push_back(std::move(copy));
        return Write::accepted;
    }
    std::unique_ptr<Payload> receive() {
        std::lock_guard<std::mutex> lock(mu);
        if (data.empty()) return {};
        auto copy = std::move(data.front());
        data.pop_front();
        return copy;
    }
    bool notice(unsigned id) {
        std::lock_guard<std::mutex> lock(mu);
        if (control.size() == capacity) return false;
        control.push_back(id);
        return true;
    }
    bool receive_notice(std::uint64_t expected, unsigned& id) {
        std::lock_guard<std::mutex> lock(mu);
        if (expected != epoch || control.empty()) return false;
        id = control.front(); control.pop_front(); return true;
    }
    bool handoff(std::uint64_t expected) {
        std::lock_guard<std::mutex> lock(mu);
        if (expected != epoch || epoch == UINT64_MAX) return false;
        ++epoch; return true;
    }
    void close() {
        std::lock_guard<std::mutex> lock(mu);
        closed = true;
    }
};

int main() {
    Channel ch;
    {
        Payload source{{1, 2, 3}};
        assert(ch.send(source, 1) == Write::accepted);
        assert(ch.send(source, 1) == Write::accepted);
        assert(ch.send(source, 1) == Write::full);
        source.values[0] = 99;
        assert(ch.notice(10) && ch.notice(11) && !ch.notice(12));
        assert(ch.handoff(1) && !ch.handoff(1));
        assert(ch.send(source, 1) == Write::stale);
    } // source dies before delivery
    unsigned event = 0;
    assert(!ch.receive_notice(1, event));
    assert(ch.receive_notice(2, event) && event == 10);
    assert(ch.receive_notice(2, event) && event == 11);
    ch.close();
    Payload late{{9}};
    assert(ch.send(late, 2) == Write::closed);
    auto a = ch.receive(), b = ch.receive();
    assert(a && b && a.get() != b.get());
    assert(a->values.data() != b->values.data());
    assert(a->values[0] == 1 && b->values[0] == 1);
    a->values[0] = 55;
    assert(b->values[0] == 1 && !ch.receive());

    // Race admission, close, and authority handoff. Every accepted payload
    // must remain drainable exactly once, including after source destruction.
    for (unsigned round = 0; round < 200; ++round) {
        Channel q;
        std::atomic<unsigned> accepted{0};
        auto producer = [&](int id) {
            Payload p{{id}};
            if (q.send(p, 1) == Write::accepted) ++accepted;
        };
        std::thread x(producer, 1), y(producer, 2);
        std::thread z([&] { assert(q.handoff(1)); q.close(); });
        x.join(); y.join(); z.join();
        unsigned seen = 0, drained = 0;
        while (auto value = q.receive()) {
            int id = value->values.at(0);
            assert(id == 1 || id == 2);
            unsigned bit = 1u << id;
            assert((seen & bit) == 0); seen |= bit; ++drained;
        }
        assert(drained == accepted.load());
        assert(q.send(late, 1) == Write::stale);
        assert(q.send(late, 2) == Write::closed);
    }
    std::cout << "PASS: independent copies, source destruction, CONTROL capacity, "
                 "handoff fencing, close/drain and 200 concurrent schedules\n";
}
