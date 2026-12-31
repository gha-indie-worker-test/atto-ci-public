// Host reference: fixed 0->1 and 1->2 routes, trusted logical credits only.
// Route lock precedes ordered endpoint locks; ordinary admission is shard-local.
// No persistence, raw-pointer ownership, or physical cache allocation claim.
#include <array>
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <limits>
#include <mutex>
#include <thread>
static void check(bool b) { if (!b) std::abort(); }
enum class Result { ok, denied, retry };
struct Ticket { unsigned route; uint64_t generation; };
struct Shard { std::mutex lock; uint64_t cap=0, used=0; bool online=true; };
struct Route { std::mutex lock; uint64_t gen=0, pending=0; };
class Ledger {
    std::array<Shard,3> s;
    std::array<Route,2> r;
public:
    Ledger(uint64_t a,uint64_t b,uint64_t c,uint64_t gen=0) {
        check(b<=UINT64_MAX-a && c<=UINT64_MAX-a-b);
        s[0].cap=a;s[1].cap=b;s[2].cap=c;r[0].gen=gen;r[1].gen=gen;
    }
    Result lease(unsigned i,uint64_t n,bool reserve) {
        if(i>=3||!n)return Result::denied;
        auto& x=s[i];std::unique_lock guard(x.lock,std::try_to_lock);
        if(!guard)return Result::retry;
        if(reserve){if(!x.online||x.used||n>x.cap)return Result::denied;x.used=n;}
        else {if(x.used!=n)return Result::denied;x.used=0;}
        return Result::ok;
    }
    Result online(unsigned i,bool on) {
        if(i>=3)return Result::denied;
        std::unique_lock guard(s[i].lock,std::try_to_lock);
        if(!guard)return Result::retry;
        s[i].online=on;return Result::ok;
    }
    Result prepare(unsigned i,uint64_t n,Ticket& out) {
        out={2,0};if(i>=2||!n)return Result::denied;
        auto& x=r[i];std::unique_lock route(x.lock,std::try_to_lock);
        if(!route)return Result::retry;
        if(x.pending||x.gen==UINT64_MAX)return Result::denied;
        // Check both endpoint snapshots under ordered locks; never wait.
        auto& a=s[i];auto& b=s[i+1];std::unique_lock ga(a.lock,std::try_to_lock);
        if(!ga)return Result::retry;
        std::unique_lock gb(b.lock,std::try_to_lock);if(!gb)return Result::retry;
        if(!a.online||!b.online||n>a.cap-a.used)return Result::denied;
        a.cap-=n;x.pending=n;out={i,++x.gen};return Result::ok;
    }
    Result settle(Ticket t,bool commit) {
        if(t.route>=2||!t.generation)return Result::denied;
        auto& x=r[t.route];std::unique_lock route(x.lock,std::try_to_lock);
        if(!route)return Result::retry;
        if(!x.pending||x.gen!=t.generation)return Result::denied;
        auto& a=s[t.route+(commit?1:0)];std::unique_lock guard(a.lock,std::try_to_lock);
        if(!guard)return Result::retry;
        // Settlement is permitted offline, including at final generation.
        check(x.pending<=UINT64_MAX-a.cap);a.cap+=x.pending;x.pending=0;return Result::ok;
    }
    // Trusted supervisor observation; a returned ticket may already be stale.
    Result pending(unsigned i,Ticket& out) {
        out={2,0};if(i>=2)return Result::denied;
        std::unique_lock guard(r[i].lock,std::try_to_lock);if(!guard)return Result::retry;
        if(!r[i].pending)return Result::denied;
        out={i,r[i].gen};return Result::ok;
    }
    // Test-only quiescent snapshot, caller has joined all workers.
    std::array<uint64_t,8> snapshot() const {
        return {s[0].cap,s[1].cap,s[2].cap,s[0].used,s[1].used,s[2].used,r[0].pending,r[1].pending};
    }
};
template<class F> Result retry(F f) {
    for(unsigned i=0;i<100000;++i){auto x=f();if(x!=Result::retry)return x;std::this_thread::yield();}
    std::abort();
}
int main() {
    uint64_t cases=0;
    for(unsigned a=0;a<=4;++a)for(unsigned b=0;b<=4-a;++b)for(unsigned c=0;c<=4-a-b;++c)
      for(unsigned i=0;i<2;++i)for(unsigned live=0;live<=(i?b:a);++live)for(unsigned n=0;n<=5;++n)
      for(bool commit:{false,true})for(unsigned mask=0;mask<4;++mask) {
        Ledger l(a,b,c);if(live)check(l.lease(i,live,true)==Result::ok);
        check(l.online(i,(mask&1)!=0)==Result::ok);check(l.online(i+1,(mask&2)!=0)==Result::ok);
        const auto before=l.snapshot();Ticket t{};const bool ok=mask==3&&n>0&&n<=before[i]-live;
        check(l.prepare(i,n,t)==(ok?Result::ok:Result::denied));auto expected=before;
        if(ok){expected[i]-=n;expected[6+i]=n;check(l.snapshot()==expected);
            check(l.online(i,false)==Result::ok&&l.online(i+1,false)==Result::ok);
            check(l.settle({i,t.generation-1},commit)==Result::denied);
            check(l.settle(t,commit)==Result::ok);expected[i+(commit?1:0)]+=n;expected[6+i]=0;
            check(l.settle(t,!commit)==Result::denied);
        }else check(t.route==2&&t.generation==0);
        check(l.snapshot()==expected);++cases;
      }
    for(unsigned k=0;k<1000;++k){
        Ledger l(2,1,0);Ticket a{},b{},observed{};
        check(l.prepare(0,1,a)==Result::ok&&l.prepare(1,1,b)==Result::ok);
        check(l.pending(0,observed)==Result::ok&&observed.generation==a.generation);
        check(l.online(1,false)==Result::ok);std::atomic<unsigned> wins{0};
        std::thread c([&]{if(retry([&]{return l.settle(a,true);})==Result::ok)++wins;});
        std::thread d([&]{if(retry([&]{return l.settle(observed,false);})==Result::ok)++wins;});
        std::thread e([&]{check(retry([&]{return l.settle(b,true);})==Result::ok);});
        c.join();d.join();e.join();check(wins==1);
        const auto x=l.snapshot();check(x[0]+x[1]+x[2]==3&&x[6]==0&&x[7]==0&&x[2]==1);
        check(l.settle(a,false)==Result::denied&&l.pending(0,observed)==Result::denied);
    }
    // Lost response after prepare: trusted supervisor discovers and cancels it.
    Ledger recovered(3,0,0);Ticket lost{},old{},fresh{};
    check(recovered.prepare(0,2,lost)==Result::ok);
    check(recovered.pending(0,old)==Result::ok&&old.generation==lost.generation);
    check(recovered.online(1,false)==Result::ok&&recovered.settle(old,false)==Result::ok);
    check(recovered.online(1,true)==Result::ok&&recovered.prepare(0,2,fresh)==Result::ok);
    check(fresh.generation==old.generation+1&&recovered.settle(old,true)==Result::denied);
    check(recovered.settle(fresh,true)==Result::ok);
    check(recovered.snapshot()==std::array<uint64_t,8>{1,2,0,0,0,0,0,0});
    Ledger end(UINT64_MAX,0,0,UINT64_MAX-1);Ticket t{};
    check(end.prepare(0,UINT64_MAX,t)==Result::ok&&t.generation==UINT64_MAX);
    check(end.settle(t,false)==Result::ok&&end.snapshot()[0]==UINT64_MAX);
    check(end.prepare(0,1,t)==Result::denied);
    std::cout<<"escrow_cases="<<cases<<" terminal_races=1000 overlapping_routes=1000\n";
}
