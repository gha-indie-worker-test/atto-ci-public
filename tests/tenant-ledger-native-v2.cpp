// Native reference only: host-owned IDs and retirement observations, not a sandbox.
#include <array>
#include <atomic>
#include <cassert>
#include <cstdint>
#include <iostream>
#include <limits>
#include <mutex>
#include <thread>
#include <vector>
using Id = std::uint64_t;
using Vec = std::array<std::uint64_t, 7>; // CPU, memory, operations, messages, handles, timers, generations
class Ledger {
    struct Tenant { Id id{}; Vec cap{}, used{}; bool open{}; };
    enum class Phase { reserved, committed, cancelling };
    struct Ticket { Id id{}, owner{}; Vec charge{}; Phase phase{}; };
    std::mutex mu;
    Vec cap, used{};
    std::array<Tenant, 4> tenants{};
    std::array<Ticket, 64> tickets{};
    Id next{1}, cpu_epoch{0};
    Id mint() { return next == std::numeric_limits<Id>::max() ? 0 : next++; }
    Tenant* tenant(Id id) { if (id) for (auto& t: tenants) if (t.id == id) return &t; return nullptr; }
    Ticket* ticket(Id owner, Id id) { if (id && owner) for (auto& t: tickets) if (t.id == id && t.owner == owner) return &t; return nullptr; }
    static bool fits(const Vec& u, const Vec& d, const Vec& c) {
        for (unsigned i=0;i<7;i++) if (u[i]>c[i] || d[i]>c[i]-u[i]) return false;
        return true;
    }
public:
    explicit Ledger(Vec limit): cap(limit) {}
    Id create(Vec limit) {
        std::lock_guard lock(mu); if (!fits({},limit,cap)) return 0;
        for (auto& t:tenants) if (!t.id) { auto id=mint(); if(id) t={id,limit,{},true}; return id; }
        return 0;
    }
    Id reserve(Id owner, Vec d) {
        std::lock_guard lock(mu); auto* t=tenant(owner); bool any=false; for(auto n:d) any|=n!=0;
        if(!t || !t->open || !any || !fits(t->used,d,t->cap) || !fits(used,d,cap)) return 0;
        for(auto& x:tickets) if(!x.id) {auto id=mint(); if(!id) return 0; x={id,owner,d,Phase::reserved};
            for(unsigned i=0;i<7;i++){t->used[i]+=d[i]; used[i]+=d[i];} return id;} return 0;
    }
    bool commit(Id owner, Id id) { std::lock_guard lock(mu); auto* t=tenant(owner); auto* x=ticket(owner,id); if(!t || !t->open || !x || x->phase!=Phase::reserved) return false; x->phase=Phase::committed; return true; }
    bool cancel(Id owner, Id id) { std::lock_guard lock(mu); auto* x=ticket(owner,id); if(!x || x->phase==Phase::cancelling) return false; x->phase=Phase::cancelling; return true; }
    bool close(Id owner) { std::lock_guard lock(mu); auto* t=tenant(owner); if(!t || !t->open) return false; t->open=false; for(auto& x:tickets) if(x.id && x.owner==owner) x.phase=Phase::cancelling; return true; }
    bool settle(Id owner, Id id, bool retired, std::uint64_t cpu) {
        std::lock_guard lock(mu); auto* t=tenant(owner); auto* x=ticket(owner,id);
        if(!t || !x || x->phase==Phase::reserved || !retired || cpu>x->charge[0]) return false;
        for(unsigned i=0;i<7;i++){auto refund=x->charge[i]-(i==0?cpu:0);t->used[i]-=refund;used[i]-=refund;} *x={}; return true;
    }
    bool destroy(Id owner) { std::lock_guard lock(mu); auto* t=tenant(owner); if(!t || t->open) return false; for(auto& x:tickets) if(x.id && x.owner==owner) return false; *t={}; return true; }
    // Trusted scheduler supplies a due window tick; keep live CPU charges.
    bool advance_cpu_window(Id expected) {
        std::lock_guard lock(mu);
        if(expected!=cpu_epoch || cpu_epoch==std::numeric_limits<Id>::max()) return false;
        used[0]=0; for(auto& t:tenants) t.used[0]=0;
        for(auto& x:tickets) if(x.id) {used[0]+=x.charge[0]; tenant(x.owner)->used[0]+=x.charge[0];}
        ++cpu_epoch; return true;
    }
    Vec host_usage() {std::lock_guard lock(mu);return used;}
};
int main() {
    // Atomic vector denial for each dimension; stale and foreign tickets.
    Vec cap;cap.fill(5);Vec four;four.fill(4);Vec one;one.fill(1);
    for(unsigned i=0;i<7;i++) {Ledger l(cap);auto a=l.create(four),b=l.create(four);Vec d{};d[i]=4;auto x=l.reserve(a,d);assert(x);Vec req=one;req[i]=2;assert(!l.reserve(b,req));assert(l.host_usage()==d);assert(!l.commit(b,x));assert(l.cancel(a,x));assert(!l.settle(a,x,false,0));assert(l.settle(a,x,true,0));assert(!l.settle(a,x,true,0));assert(l.host_usage()==Vec{});}
    // Exactly one admission wins a race for a single host slot. No hidden partial allocation.
    for(int i=0;i<200;i++){Ledger l(one);auto a=l.create(one),b=l.create(one);Id x=0,y=0;std::thread p([&]{x=l.reserve(a,one);}),q([&]{y=l.reserve(b,one);});p.join();q.join();assert(bool(x)!=bool(y));assert(l.host_usage()==one);auto t=x?a:b,id=x?x:y;assert(l.cancel(t,id));assert(l.settle(t,id,true,1));Vec expected{};expected[0]=1;assert(l.host_usage()==expected);}
    // Commit vs close: either commit linearizes first, or it is rejected. Both require retirement.
    for(int i=0;i<200;i++){Ledger l(one);auto a=l.create(one);auto x=l.reserve(a,one);assert(x);bool committed=false,closed=false;std::thread p([&]{committed=l.commit(a,x);}),q([&]{closed=l.close(a);});p.join();q.join();(void)committed;assert(closed);assert(!l.commit(a,x));assert(!l.reserve(a,one));assert(!l.destroy(a));assert(l.host_usage()==one);assert(l.settle(a,x,true,0));assert(l.destroy(a));assert(l.host_usage()==Vec{});auto b=l.create(one);assert(b!=a);assert(!l.reserve(a,one));}
    // Concurrent reservations and settlement, eight threads, two tenants, bounded host slots.
    Ledger l(cap);auto a=l.create(four),b=l.create(four);std::atomic<unsigned> accepted{0};std::vector<std::thread> workers;Vec d{0,1,1,1,1,1,1};
    for(int i=0;i<8;i++)workers.emplace_back([&,i]{auto owner=i%2?a:b;for(int j=0;j<2000;j++){auto x=l.reserve(owner,d);if(!x)continue;assert(l.commit(owner,x));assert(l.settle(owner,x,true,0));assert(!l.settle(owner,x,true,0));accepted++;}});
    for(auto& w:workers)w.join();
    assert(accepted>0);assert(l.host_usage()==Vec{});assert(l.close(a)&&l.close(b));assert(l.destroy(a)&&l.destroy(b));
    // Fixed record capacity; stale IDs cannot operate on recycled slots.
    Vec big;big.fill(1000);Ledger bounded(big);auto t=bounded.create(big);std::array<Id,64> ids{};for(auto& x:ids){x=bounded.reserve(t,one);assert(x);}assert(!bounded.reserve(t,one));for(auto x:ids){assert(bounded.cancel(t,x));assert(bounded.settle(t,x,true,0));}auto fresh=bounded.reserve(t,one);assert(fresh && fresh!=ids[0]);assert(!bounded.cancel(t,ids[0]));assert(bounded.cancel(t,fresh));assert(bounded.settle(t,fresh,true,0));assert(bounded.host_usage()==Vec{});
    // Rollover vs settlement: exactly one ordering, no loss of live reservations.
    for(int i=0;i<200;i++) {
        Ledger w(one); auto owner=w.create(one); auto x=w.reserve(owner,one); assert(x && w.commit(owner,x));
        bool renewed=false,settled=false;
        std::thread p([&]{renewed=w.advance_cpu_window(0);}),q([&]{settled=w.settle(owner,x,true,1);});
        p.join();q.join();assert(renewed&&settled);assert(!w.advance_cpu_window(0));
        auto u=w.host_usage();assert(u[0]<=1);for(unsigned k=1;k<7;k++)assert(u[k]==0);
        assert(w.advance_cpu_window(1));assert(w.host_usage()==Vec{});
    }
    {Ledger w(one);auto owner=w.create(one);auto x=w.reserve(owner,one);assert(x);assert(w.close(owner));
     assert(w.advance_cpu_window(0));assert(w.host_usage()==one);assert(!w.destroy(owner));
     assert(w.settle(owner,x,true,1));assert(w.destroy(owner));assert(w.host_usage()[0]==1);
     assert(w.advance_cpu_window(1));assert(w.host_usage()==Vec{});}
    std::cout<<"PASS: seven dimensions, 200 admission races, 200 close races, 16000 stress attempts, 64 ticket slots; accepted="<<accepted<<'\n';
}
