// Research-only fixed-capacity snapshot runtime, SC baseline, full replacement.
// Each reader index admits one guard; owner must outlive callers and guards.
#include <array>
#include <atomic>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <limits>
#include <optional>
#include <thread>
#include <utility>
#include <chrono>
struct Payload { uint64_t a,b; };
static Payload value(uint64_t g){return {g,~g};}
template<size_t N> class EpochSnapshot {
    using U=uint64_t;
    static constexpr auto sc=std::memory_order_seq_cst;
    static constexpr U max_gen=std::numeric_limits<U>::max()-1;
    struct alignas(64) Slot { std::atomic<U> token{0}; };
    std::array<Slot,N> readers_{};
    std::atomic<U> generation_{0};
    std::atomic_flag writer_=ATOMIC_FLAG_INIT;
    std::array<Payload,2> data_{{value(0),value(0)}};
    const U limit_;
public:
    enum class Publish { ok,busy,exhausted };
    class Guard {
        EpochSnapshot* owner_; size_t index_; U g_;
        friend class EpochSnapshot;
        Guard(EpochSnapshot* o,size_t i,U g):owner_(o),index_(i),g_(g){}
    public:
        Guard(const Guard&)=delete;
        Guard& operator=(const Guard&)=delete;
        Guard(Guard&& x) noexcept:owner_(std::exchange(x.owner_,nullptr)),index_(x.index_),g_(x.g_){}
        Guard& operator=(Guard&&)=delete;
        ~Guard(){if(owner_) owner_->readers_[index_].token.store(0,sc);}
        U generation() const {assert(owner_);return g_;}
        Payload read() const {assert(owner_);return owner_->data_[g_%2];}
    };
    explicit EpochSnapshot(U limit=max_gen):limit_(limit<=max_gen?limit:max_gen){}
    EpochSnapshot(const EpochSnapshot&)=delete;
    EpochSnapshot& operator=(const EpochSnapshot&)=delete;
    ~EpochSnapshot(){for(auto& r:readers_) assert(r.token.load(sc)==0);}
    std::optional<Guard> try_read(size_t i){
        if(i>=N) return std::nullopt;
        U g=generation_.load(sc),empty=0;
        auto& token=readers_[i].token;
        if(!token.compare_exchange_strong(empty,g+1,sc,sc)) return std::nullopt;
        if(generation_.load(sc)!=g){token.store(0,sc);return std::nullopt;}
        return Guard(this,i,g);
    }
    Publish try_publish(Payload p){
        if(writer_.test_and_set(sc)) return Publish::busy;
        struct Unlock {std::atomic_flag& f;~Unlock(){f.clear(sc);}} unlock{writer_};
        U g=generation_.load(sc);
        if(g>=limit_) return Publish::exhausted;
        U inactive=(g+1)%2;
        for(auto& r:readers_){U t=r.token.load(sc);if(t && (t-1)%2==inactive) return Publish::busy;}
        data_[inactive]=p;
        generation_.store(g+1,sc);
        return Publish::ok;
    }
};
template<class G> static void verify(const G& g){auto p=g.read();assert(p.a==g.generation()&&p.b==~p.a);}
static void deterministic(){
    using S=EpochSnapshot<2>; S s(2);
    assert(!s.try_read(2));
    auto a=s.try_read(0);assert(a&&!s.try_read(0));
    {auto m=std::move(*a);a.reset();verify(m);assert(!s.try_read(0));
     assert(s.try_publish(value(1))==S::Publish::ok);
     auto b=s.try_read(1);assert(b);verify(*b);verify(m);
     assert(s.try_publish(value(2))==S::Publish::busy);}
    assert(s.try_publish(value(2))==S::Publish::ok);
    assert(s.try_publish(value(3))==S::Publish::exhausted);
    auto c=s.try_read(0);assert(c);verify(*c);
}
static void stress(){
    constexpr size_t N=4;constexpr uint64_t count=100000;
    using S=EpochSnapshot<N>;S s;
    std::atomic<bool> start{false},done{false};std::atomic<unsigned> ready{0};
    std::array<std::thread,N> threads;std::array<uint64_t,N> reads{},retries{};
    for(size_t i=0;i<N;++i) threads[i]=std::thread([&,i]{
        auto initial=s.try_read(i);assert(initial);verify(*initial);initial.reset();++ready;
        while(!start.load()) std::this_thread::yield();
        do {auto g=s.try_read(i);if(g){verify(*g);if(reads[i]%32==0)std::this_thread::yield();verify(*g);++reads[i];}else{++retries[i];std::this_thread::yield();}}while(!done.load());
    });
    while(ready.load()!=N)std::this_thread::yield();
    auto begin=std::chrono::steady_clock::now();start.store(true);uint64_t busy=0;
    for(uint64_t g=1;g<=count;){auto r=s.try_publish(value(g));if(r==S::Publish::ok)++g;else{assert(r==S::Publish::busy);++busy;std::this_thread::yield();}}
    done.store(true);for(auto& t:threads)t.join();
    auto end=s.try_read(0);assert(end&&end->generation()==count);verify(*end);
    uint64_t r=0,f=0;for(size_t i=0;i<N;++i){assert(reads[i]);r+=reads[i];f+=retries[i];}
    auto ms=std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now()-begin).count();
    std::printf("PASS publications=%llu reads=%llu retries=%llu busy=%llu ms=%lld\n",(unsigned long long)count,(unsigned long long)r,(unsigned long long)f,(unsigned long long)busy,(long long)ms);
}
int main(){deterministic();stress();}
