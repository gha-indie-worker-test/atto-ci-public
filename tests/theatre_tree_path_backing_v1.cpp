#include <array>
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <limits>
#include <mutex>
#include <thread>

// Trusted host reference: fixed validated topology, bounded records, one mutex.
static void check(bool ok) { if (!ok) std::abort(); }
template<unsigned N, unsigned M> class Tree final {
    static_assert(N > 0 && M > 0);
    using U = std::uint64_t;
    struct Entry { U epoch=0, bytes=0; unsigned node=0, refs=0; bool reserved=false; };
    const std::array<unsigned,N> parent_;
    const std::array<U,N> limit_;
    std::array<U,N> used_{};
    std::array<bool,N> sealed_{};
    std::array<Entry,M> entries_{};
    bool valid_=false;
    std::mutex mu_;
public:
    struct Ticket { unsigned slot=M; U epoch=0; };
    Tree(std::array<unsigned,N> parent, std::array<U,N> limit):parent_(parent),limit_(limit) {
        if (parent_[0]!=N) return;
        for (unsigned i=1;i<N;++i) {
            unsigned v=i, steps=0;
            while (v!=0 && v<N && steps<N) { v=parent_[v]; ++steps; }
            if (v!=0) return;
        }
        valid_=true;
    }
    bool valid() const noexcept { return valid_; }
    bool reserve(unsigned node,U bytes,Ticket& out) {
        std::lock_guard<std::mutex> l(mu_); out={};
        if (!valid_ || node>=N || !bytes) return false;
        unsigned slot=0;
        while(slot<M && (entries_[slot].bytes || entries_[slot].epoch==std::numeric_limits<U>::max())) ++slot;
        if(slot==M) return false;
        for(unsigned v=node;v<N;v=parent_[v])
            if(sealed_[v] || bytes>limit_[v]-used_[v]) return false;
        for(unsigned v=node;v<N;v=parent_[v]) used_[v]+=bytes;
        auto& e=entries_[slot]; ++e.epoch; e.node=node; e.bytes=bytes; e.reserved=true;
        out={slot,e.epoch}; return true;
    }
    bool publish(Ticket t,unsigned refs) {
        std::lock_guard<std::mutex> l(mu_); auto* e=lookup(t);
        if(!e || !e->reserved || !refs || sealed_[e->node]) return false;
        e->reserved=false; e->refs=refs; return true;
    }
    bool cancel(Ticket t) {
        std::lock_guard<std::mutex> l(mu_); auto* e=lookup(t);
        if(!e || !e->reserved) return false;
        refund(*e); return true;
    }
    bool finish(Ticket t) {
        std::lock_guard<std::mutex> l(mu_); auto* e=lookup(t);
        if(!e || e->reserved || !e->refs) return false;
        if(!--e->refs) refund(*e);
        return true;
    }
    bool seal(unsigned node) {
        std::lock_guard<std::mutex> l(mu_);
        if(!valid_ || node>=N) return false;
        for(unsigned i=0;i<N;++i) if(descendant(i,node)) sealed_[i]=true;
        for(auto& e:entries_) if(e.bytes && e.reserved && sealed_[e.node]) refund(e);
        return true;
    }
    std::array<U,N> snapshot() { std::lock_guard<std::mutex> l(mu_); return used_; }
private:
    Entry* lookup(Ticket t) noexcept {
        if(t.slot>=M || !t.epoch) return nullptr;
        auto& e=entries_[t.slot]; return e.bytes && e.epoch==t.epoch ? &e : nullptr;
    }
    bool descendant(unsigned v,unsigned ancestor) const noexcept {
        for(;v<N;v=parent_[v]) if(v==ancestor) return true;
        return false;
    }
    void refund(Entry& e) noexcept {
        for(unsigned v=e.node;v<N;v=parent_[v]) { check(used_[v]>=e.bytes); used_[v]-=e.bytes; }
        e.bytes=0; e.refs=0; e.reserved=false;
    }
};
int main() {
    using U=std::uint64_t; using T=Tree<6,4>;
    constexpr U max=std::numeric_limits<U>::max();
    const std::array<unsigned,6> parent{6,0,0,1,3,4};
    const std::array<U,6> limit{max,max,max,max,max,max};
    const std::array<U,6> zero{};
    { T a({6,2,1,1,3,4},limit), b({6,0,7,1,3,4},limit), c({0,0,0,1,3,4},limit);
      T::Ticket t; check(!a.valid()&&!b.valid()&&!c.valid()&&!a.reserve(1,1,t)&&!b.seal(0)); }
    { T a({6,3,0,0,3,4},limit); T::Ticket t; check(a.valid()&&a.reserve(1,1,t)&&a.cancel(t)&&a.snapshot()==zero); }
    constexpr unsigned rounds=256;
    for(unsigned i=0;i<rounds;++i) {
        T t(parent,limit); T::Ticket a,b,c;
        check(t.valid()&&t.reserve(5,max,a));
        auto full=t.snapshot(); check((full==std::array<U,6>{max,max,0,max,max,max}));
        check(!t.reserve(2,1,b)&&t.snapshot()==full);
        check(t.publish(a,2)&&t.finish(a)&&t.snapshot()==full);
        check(t.finish(a)&&!t.finish(a)&&t.snapshot()==zero);
        check(t.reserve(2,1,b)&&!t.cancel(a)&&t.reserve(3,2,c));
        check((t.snapshot()==std::array<U,6>{3,2,1,2,0,0}));
        check(t.seal(1)&&!t.publish(c,1)&&!t.reserve(5,1,a));
        check((t.snapshot()==std::array<U,6>{1,0,1,0,0,0}));
        check(t.cancel(b)&&t.snapshot()==zero);
    }
    for(unsigned i=0;i<rounds;++i) {
        T t(parent,limit); T::Ticket a,b,c;
        check(t.reserve(5,2,a)&&t.publish(a,2)&&t.reserve(4,3,b)&&t.reserve(2,1,c));
        check(t.publish(c,1)); std::atomic<bool> go{false};
        auto finish=[&]{while(!go.load(std::memory_order_acquire))std::this_thread::yield();check(t.finish(a));};
        std::thread x(finish),y(finish); go.store(true,std::memory_order_release); check(t.seal(1)); x.join();y.join();
        check((t.snapshot()==std::array<U,6>{1,0,1,0,0,0}));
        check(!t.cancel(b)&&!t.finish(a)&&t.finish(c)&&t.snapshot()==zero);
    }
    std::cout<<"TREE_PASS boundary="<<rounds<<" concurrent="<<rounds<<" topology_cases=4\n";
}
