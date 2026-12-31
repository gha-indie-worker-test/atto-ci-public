// Standalone host experiment; no guest lowering or arbitrary-T replication claim.
#include <array>
#include <atomic>
#include <cassert>
#include <cstdint>
#include <iostream>
#include <limits>
#include <thread>

struct Snapshot { uint64_t version, inverse; };
constexpr bool admissible(uint64_t ticket) {
    return !(ticket & 1) && ticket < std::numeric_limits<uint64_t>::max()-1;
}
template <size_t N> class LeftRight {
    struct alignas(64) Slot { std::atomic<uint64_t> ticket{0}; };
    std::array<Slot,N> slots{};
    std::array<Snapshot,2> replicas{{{0,~uint64_t{0}},{0,~uint64_t{0}}}};
    std::atomic<unsigned> active{0};
    std::atomic_flag writer = ATOMIC_FLAG_INIT;
public:
    bool try_read(size_t id, Snapshot& out) {
        if (id>=N) return false;
        auto& ticket=slots[id].ticket;
        auto before=ticket.load();
        if (!admissible(before) || !ticket.compare_exchange_strong(before,before+1)) return false;
        out=replicas[active.load()];
        ticket.store(before+2);
        return true;
    }
    bool try_publish(uint64_t value) {
        if (writer.test_and_set()) return false;
        auto old=active.load();
        replicas[1-old]={value,~value};
        active.store(1-old);
        for (auto& slot:slots) {
            const auto observed=slot.ticket.load();
            if (observed & 1) while (slot.ticket.load()==observed) std::this_thread::yield();
        }
        replicas[old]={value,~value};
        writer.clear();
        return true;
    }
};
int main() {
    static_assert(admissible(0));
    static_assert(!admissible(1));
    static_assert(!admissible(UINT64_MAX-1));
    static_assert(!admissible(UINT64_MAX));
    static_assert(admissible(UINT64_MAX-3));
    LeftRight<4> data;
    Snapshot initial{};
    assert(!data.try_read(4,initial));
    assert(data.try_read(0,initial) && initial.version==0 && initial.inverse==UINT64_MAX);
    std::atomic<unsigned> ready{0};
    std::atomic<bool> go{false};
    std::array<std::thread,4> readers;
    for (size_t i=0;i<readers.size();++i) readers[i]=std::thread([&,i]{
        ready.fetch_add(1);
        while (!go.load()) std::this_thread::yield();
        uint64_t last=0;
        for (unsigned j=0;j<100000;++j) {
            Snapshot s{};
            assert(data.try_read(i,s));
            assert(s.inverse==~s.version && s.version>=last && s.version<=20000);
            last=s.version;
        }
    });
    while (ready.load()!=4) std::this_thread::yield();
    go.store(true);
    for (uint64_t v=1;v<=20000;++v) assert(data.try_publish(v));
    for (auto& t:readers) t.join();
    for (size_t i=0;i<4;++i) {
        Snapshot s{};
        assert(data.try_read(i,s) && s.version==20000 && s.inverse==~s.version);
    }
    std::cout << "PASS: 400000 concurrent reader iterations, 20000 publications, four final snapshots\n";
}
