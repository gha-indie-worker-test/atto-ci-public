// Host-only SPSC reference. Not production scheduler code.
#include <array>
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <thread>

struct Descriptor { std::uint64_t sequence, check; };
constexpr std::uint64_t checksum(std::uint64_t n) { return n ^ 0xd6e8feb86659fd93ULL; }
static void require(bool ok) { if (!ok) std::abort(); }

template<std::size_t N> class Ring {
    static_assert(N > 0);
    // 64-byte separation is an experimental layout, not a topology guarantee.
    struct alignas(64) Producer { std::atomic<std::uint64_t> tail{0}; std::uint64_t cached_head=0; } p;
    struct alignas(64) Consumer { std::atomic<std::uint64_t> head{0}; std::uint64_t cached_tail=0; } c;
    alignas(64) std::array<Descriptor,N> slots{};
public:
    // One producer; counters must not wrap during the ring's lifetime.
    bool push(Descriptor d) {
        const auto t=p.tail.load(std::memory_order_relaxed);
        if (t==UINT64_MAX) return false;
        if (t-p.cached_head==N) {
            p.cached_head=c.head.load(std::memory_order_acquire);
            if (t-p.cached_head==N) return false;
        }
        slots[t%N]=d;
        p.tail.store(t+1,std::memory_order_release);
        return true;
    }
    // One consumer; a slot is returned only after its descriptor is copied.
    bool pop(Descriptor& d) {
        const auto h=c.head.load(std::memory_order_relaxed);
        if (h==c.cached_tail) {
            c.cached_tail=p.tail.load(std::memory_order_acquire);
            if (h==c.cached_tail) return false;
        }
        d=slots[h%N];
        c.head.store(h+1,std::memory_order_release);
        return true;
    }
};

template<std::size_t N> void run() {
    constexpr std::uint64_t count=200000;
    Ring<N> q;
    Descriptor out{0,0};
    require(!q.pop(out));
    for(std::uint64_t i=0;i<N;++i) require(q.push({i,checksum(i)}));
    require(!q.push({N,checksum(N)}));
    std::thread producer([&]{
        for(std::uint64_t i=N;i<count;++i)
            while(!q.push({i,checksum(i)})) std::this_thread::yield();
    });
    std::thread consumer([&]{
        for(std::uint64_t i=0;i<count;++i){
            Descriptor d{};
            while(!q.pop(d)) std::this_thread::yield();
            require(d.sequence==i && d.check==checksum(i));
        }
    });
    producer.join(); consumer.join();
    require(!q.pop(out));
    std::cout << "SPSC_REFERENCE_PASS capacity=" << N << " transfers=" << count << '\n';
}
int main(){ run<1>(); run<2>(); run<64>(); }
