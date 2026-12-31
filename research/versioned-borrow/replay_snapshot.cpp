// Research only: bounded deterministic log, SC, fixed reader slots, single admitted writer.
#include <array>
#include <atomic>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <limits>
#include <optional>
#include <thread>
#include <utility>
using U=uint64_t;
using State=std::array<U,2>;
struct Op { unsigned field; U delta; };
using Batch=std::array<Op,2>;
static bool apply_batch(State& s,const Batch& b){
    State next=s;
    for(auto op:b){if(op.field>=next.size()||op.delta>UINT64_MAX-next[op.field])return false;next[op.field]+=op.delta;}
    s=next;return true;
}
class Replay {
    static constexpr auto sc=std::memory_order_seq_cst;
    struct alignas(64) Slot { std::atomic<U> token{0}; };
    std::array<Slot,4> readers_{};
    std::atomic<U> gen_{0};std::atomic_flag writer_=ATOMIC_FLAG_INIT;
    std::array<State,2> data_{};Batch log_{};bool pending_=false;
public:
    enum class Result { ok,busy,invalid,exhausted };
    class Guard {
        Replay* owner_;unsigned i_;U g_;friend class Replay;
        Guard(Replay* o,unsigned i,U g):owner_(o),i_(i),g_(g){}
    public:
        Guard(const Guard&)=delete;Guard& operator=(const Guard&)=delete;
        Guard(Guard&& x) noexcept:owner_(std::exchange(x.owner_,nullptr)),i_(x.i_),g_(x.g_){}
        ~Guard(){if(owner_)owner_->readers_[i_].token.store(0,sc);}
        State read() const {assert(owner_);return owner_->data_[g_%2];}
        U generation()const{assert(owner_);return g_;}
    };
    Replay()=default;Replay(const Replay&)=delete;Replay& operator=(const Replay&)=delete;
    ~Replay(){for(auto& r:readers_)assert(r.token.load(sc)==0);}
    std::optional<Guard> read(unsigned i){
        if(i>=readers_.size())return std::nullopt;
        U g=gen_.load(sc),empty=0;auto& t=readers_[i].token;
        if(!t.compare_exchange_strong(empty,g+1,sc,sc))return std::nullopt;
        if(gen_.load(sc)!=g){t.store(0,sc);return std::nullopt;}return Guard(this,i,g);
    }
    Result publish(const Batch& b){
        if(writer_.test_and_set(sc))return Result::busy;
        struct Unlock{std::atomic_flag& f;~Unlock(){f.clear(sc);}} unlock{writer_};
        U g=gen_.load(sc);if(g==UINT64_MAX-1)return Result::exhausted;
        U old=1-g%2;
        for(auto& r:readers_){U t=r.token.load(sc);if(t&&(t-1)%2==old)return Result::busy;}
        // Replay only after every old-slot reader drains; no arbitrary callbacks.
        if(pending_){if(!apply_batch(data_[old],log_)||data_[old]!=data_[g%2])std::abort();pending_=false;}
        if(!apply_batch(data_[old],b))return Result::invalid;
        log_=b;pending_=true;gen_.store(g+1,sc);return Result::ok;
    }
};
static constexpr Batch batch{{{0,1},{1,2}}};
static void verify(const Replay::Guard& g){auto s=g.read();assert(s[0]==g.generation()&&s[1]==2*g.generation());}
static void deterministic(){
    Replay s;auto a=s.read(0);assert(a&&!s.read(0)&&!s.read(4));verify(*a);
    assert(s.publish(batch)==Replay::Result::ok);auto b=s.read(1);assert(b);verify(*b);verify(*a);
    assert(s.publish(batch)==Replay::Result::busy);a.reset();
    Batch invalid{{{0,10},{2,1}}};assert(s.publish(invalid)==Replay::Result::invalid);verify(*b);
    auto c=s.read(2);assert(c&&c->generation()==1);verify(*c);c.reset();
    Batch overflow{{{0,1},{1,UINT64_MAX}}};assert(s.publish(overflow)==Replay::Result::invalid);
    assert(s.publish(batch)==Replay::Result::ok);verify(*b);b.reset();
    auto d=s.read(0);assert(d&&d->generation()==2);verify(*d);
}
static void stress(){
    Replay s;std::atomic<bool> start{false},done{false};std::atomic<unsigned> ready{0};
    std::array<std::thread,4> ts;std::array<U,4> counts{};
    for(unsigned i=0;i<4;i++)ts[i]=std::thread([&,i]{auto first=s.read(i);assert(first);verify(*first);first.reset();++ready;while(!start.load())std::this_thread::yield();do{auto g=s.read(i);if(g){verify(*g);if(counts[i]%32==0)std::this_thread::yield();verify(*g);++counts[i];}}while(!done.load());});
    while(ready.load()!=4){std::this_thread::yield();}
    start.store(true);
    constexpr U N=100000;for(U n=0;n<N;){auto r=s.publish(batch);if(r==Replay::Result::ok)++n;else{assert(r==Replay::Result::busy);std::this_thread::yield();}}
    done.store(true);for(auto& t:ts)t.join();auto last=s.read(0);assert(last&&last->generation()==N);verify(*last);
    U total=0;for(auto n:counts){assert(n>0);total+=n;}std::printf("PASS publications=%llu reads=%llu\n",(unsigned long long)N,(unsigned long long)total);
}
int main(){deterministic();stress();}
