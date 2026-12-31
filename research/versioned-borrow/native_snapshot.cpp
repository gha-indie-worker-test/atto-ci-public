// Research-only two-slot full-snapshot replacement, not operation-log Left-Right.
// C++17 SC baseline. Container must outlive every guard and caller.
#include <atomic>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <limits>
#include <optional>
#include <thread>
#include <utility>
#include <array>

struct Payload { uint64_t a, b; };
static Payload value(uint64_t g) { return {g, ~g}; }

class Snapshot {
    using U = uint64_t;
    static constexpr auto sc = std::memory_order_seq_cst;
    std::atomic<U> generation_{0};
    std::array<std::atomic<U>,2> pins_{{0,0}};
    std::atomic_flag writer_ = ATOMIC_FLAG_INIT;
    std::array<Payload,2> slots_{{value(0),value(0)}};
    const U generation_limit_, pin_limit_;
public:
    enum class Publish { ok, busy, exhausted };
    class Guard {
        Snapshot* owner_;
        U g_;
        friend class Snapshot;
        Guard(Snapshot* owner, U g) noexcept : owner_(owner), g_(g) {}
    public:
        Guard(const Guard&) = delete;
        Guard& operator=(const Guard&) = delete;
        Guard(Guard&& other) noexcept : owner_(std::exchange(other.owner_,nullptr)), g_(other.g_) {}
        Guard& operator=(Guard&&) = delete;
        ~Guard() { if(owner_) owner_->pins_[g_%2].fetch_sub(1,sc); }
        U generation() const { assert(owner_); return g_; }
        Payload read() const { assert(owner_); return owner_->slots_[g_%2]; }
    };
    explicit Snapshot(U limit=std::numeric_limits<U>::max(),U pin_limit=std::numeric_limits<U>::max())
        : generation_limit_(limit),pin_limit_(pin_limit) {}
    Snapshot(const Snapshot&) = delete;
    Snapshot& operator=(const Snapshot&) = delete;
    ~Snapshot() { assert(pins_[0].load(sc)==0 && pins_[1].load(sc)==0); }
    std::optional<Guard> try_read() noexcept {
        const U g=generation_.load(sc);
        auto& p=pins_[g%2];
        U n=p.load(sc);
        if(n>=pin_limit_ || !p.compare_exchange_strong(n,n+1,sc,sc)) return std::nullopt;
        if(generation_.load(sc)!=g) { p.fetch_sub(1,sc); return std::nullopt; }
        return Guard(this,g);
    }
    Publish try_publish(Payload next) noexcept {
        if(writer_.test_and_set(sc)) return Publish::busy;
        struct Unlock { std::atomic_flag& f; ~Unlock(){ f.clear(sc); } } unlock{writer_};
        const U g=generation_.load(sc);
        if(g==generation_limit_) return Publish::exhausted;
        const U inactive=(g+1)%2;
        if(pins_[inactive].load(sc)!=0) return Publish::busy;
        slots_[inactive]=next;
        generation_.store(g+1,sc);
        return Publish::ok;
    }
    bool atomics_lock_free() const noexcept { return generation_.is_lock_free() && pins_[0].is_lock_free() && pins_[1].is_lock_free(); }
};

static void verify(const Snapshot::Guard& g) {
    auto v=g.read(); assert(v.a==g.generation() && v.b==~v.a);
}
static void deterministic() {
    Snapshot s(3,2);
    auto a=s.try_read(); auto b=s.try_read(); assert(a&&b&&!s.try_read());
    auto moved=std::move(*a); a.reset(); verify(moved);
    assert(s.try_publish(value(1))==Snapshot::Publish::ok);
    assert(s.try_publish(value(2))==Snapshot::Publish::busy);
    verify(moved); verify(*b); b.reset();
    assert(s.try_publish(value(2))==Snapshot::Publish::busy);
    auto c=s.try_read(); assert(c&&c->generation()==1); verify(*c);
    // moved is still alive until scope exit. Separate instance exercises saturation.
    Snapshot t(2,1);
    assert(t.try_publish(value(1))==Snapshot::Publish::ok);
    assert(t.try_publish(value(2))==Snapshot::Publish::ok);
    assert(t.try_publish(value(3))==Snapshot::Publish::exhausted);
    auto d=t.try_read(); assert(d&&d->generation()==2); verify(*d);
}
static void stress() {
    constexpr uint64_t N=100000;
    Snapshot s;
    std::atomic<bool> start{false}, done{false};
    std::atomic<uint64_t> reads{0}, retries{0}, busy{0};
    std::array<std::thread,4> readers;
    for(auto& th:readers) th=std::thread([&]{
        while(!start.load()) std::this_thread::yield();
        uint64_t local=0;
        do {
            auto g=s.try_read();
            if(g) { verify(*g); if(local%32==0) std::this_thread::yield(); verify(*g); ++local; }
            else { ++retries; std::this_thread::yield(); }
        } while(!done.load());
        reads.fetch_add(local);
    });
    start.store(true);
    for(uint64_t g=1;g<=N;){
        auto r=s.try_publish(value(g));
        if(r==Snapshot::Publish::ok) ++g;
        else { assert(r==Snapshot::Publish::busy); ++busy; std::this_thread::yield(); }
    }
    done.store(true);
    for(auto& th:readers) th.join();
    auto end=s.try_read(); assert(end&&end->generation()==N); verify(*end);
    assert(reads.load()>0);
    std::printf("PASS publications=%llu reads=%llu read_retries=%llu writer_busy=%llu atomics_lock_free=%d\n",
        (unsigned long long)N,(unsigned long long)reads.load(),(unsigned long long)retries.load(),(unsigned long long)busy.load(),s.atomics_lock_free());
}
int main(){ deterministic(); stress(); }
