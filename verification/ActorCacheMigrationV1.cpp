// Host accounting reference only. Physical copy/discard/drain attestations
// are trusted. Tickets are scoped to one nonreused ledger, not guest capabilities.
#include <array>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <mutex>
#include <thread>
#include <atomic>
static void check(bool ok){if(!ok)std::abort();}
enum class Result { ok, denied, retry };
enum class Phase { local, staged, copied, published };
struct Ticket { unsigned actor; uint64_t epoch; };
struct Actor { unsigned node; uint64_t epoch; Phase phase=Phase::local; bool turn=false,pin=false; };
class Ledger {
    std::mutex lock;
    std::array<uint64_t,2> limit,charge{1,1};
    std::array<Actor,2> a;
    unsigned online=3;
    bool valid(Ticket t,Phase p) const {return t.actor<2&&t.epoch&&a[t.actor].epoch==t.epoch&&a[t.actor].phase==p;}
public:
    Ledger(uint64_t x,uint64_t y,uint64_t epoch=0):limit{x,y},a{{{0,epoch},{1,epoch}}}{check(x&&y);}
    Result set_online(unsigned n,bool value){
        if(n>=2)return Result::denied;
        std::unique_lock g(lock,std::try_to_lock);if(!g)return Result::retry;
        if(value)online|=1u<<n;else online&=~(1u<<n);return Result::ok;
    }
    Result authority(unsigned i,unsigned op){
        if(i>=2||op>=4)return Result::denied;
        std::unique_lock g(lock,std::try_to_lock);if(!g)return Result::retry;
        auto& x=a[i];
        switch(op){
            case 0:if(x.turn||x.phase!=Phase::local||!(online&(1u<<x.node)))return Result::denied;x.turn=true;break;
            case 1:if(!x.turn)return Result::denied;x.turn=false;break;
            case 2:if(!x.turn||x.pin||x.phase!=Phase::local)return Result::denied;x.pin=true;break;
            case 3:if(!x.pin)return Result::denied;x.pin=false;break;
        }
        return Result::ok;
    }
    Result prepare(unsigned i,Ticket& out){
        out={2,0};if(i>=2)return Result::denied;
        std::unique_lock g(lock,std::try_to_lock);if(!g)return Result::retry;
        auto& x=a[i];unsigned dst=1-x.node;
        if(x.phase!=Phase::local||x.turn||x.pin||x.epoch==UINT64_MAX||!(online&(1u<<dst))||charge[dst]>=limit[dst])return Result::denied;
        ++charge[dst];x.phase=Phase::staged;out={i,++x.epoch};return Result::ok;
    }
    Result copied(Ticket t){
        std::unique_lock g(lock,std::try_to_lock);if(!g)return Result::retry;
        if(!valid(t,Phase::staged))return Result::denied;
        a[t.actor].phase=Phase::copied;return Result::ok;
    }
    Result publish(Ticket t){
        std::unique_lock g(lock,std::try_to_lock);if(!g)return Result::retry;
        if(!valid(t,Phase::copied))return Result::denied;
        auto& x=a[t.actor];unsigned dst=1-x.node;
        if(!(online&(1u<<dst)))return Result::denied;
        x.node=dst;x.phase=Phase::published;return Result::ok;
    }
    Result cancel(Ticket t){
        std::unique_lock g(lock,std::try_to_lock);if(!g)return Result::retry;
        if(!valid(t,Phase::staged)&&!valid(t,Phase::copied))return Result::denied;
        auto& x=a[t.actor];--charge[1-x.node];x.phase=Phase::local;return Result::ok;
    }
    Result drain(Ticket t){
        std::unique_lock g(lock,std::try_to_lock);if(!g)return Result::retry;
        if(!valid(t,Phase::published))return Result::denied;
        auto& x=a[t.actor];--charge[1-x.node];x.phase=Phase::local;return Result::ok;
    }
    // Quiescent test snapshot only, never accessed while a worker is running.
    std::array<uint64_t,2> snapshot() const {return charge;}
    unsigned location(unsigned i) const {return a[i].node;}
};
template<class F>Result retry(F f){for(unsigned i=0;i<100000;++i){auto r=f();if(r!=Result::retry)return r;std::this_thread::yield();}std::abort();}
int main(){
    unsigned histories=0,checkpoints=0;
    for(unsigned code=0;code<8*8*8*8*8;++code){
        Ledger l(2,2);Ticket t{};unsigned phase=0,node=0,mask=3;bool pin=false,turn=false;uint64_t epoch=0;
        unsigned n=code;
        for(unsigned k=0;k<5;++k){unsigned op=n%8;n/=8;bool ok=false;Result r=Result::denied;
            switch(op){
            case 0:ok=!phase&&!turn&&!pin&&(mask&(1u<<(1-node)));r=l.prepare(0,t);if(ok){phase=1;++epoch;}break;
            case 1:ok=phase==1&&t.epoch==epoch;r=l.copied(t);if(ok)phase=2;break;
            case 2:ok=phase==2&&t.epoch==epoch&&(mask&(1u<<(1-node)));r=l.publish(t);if(ok){phase=3;node=1-node;}break;
            case 3:ok=(phase==1||phase==2)&&t.epoch==epoch;r=l.cancel(t);if(ok)phase=0;break;
            case 4:ok=phase==3&&t.epoch==epoch;r=l.drain(t);if(ok)phase=0;break;
            case 5:mask^=2;ok=true;r=l.set_online(1,(mask&2)!=0);break;
            case 6:ok=!turn&&!phase&&(mask&(1u<<node));r=l.authority(0,0);if(ok)turn=true;break;
            case 7:ok=turn;r=l.authority(0,1);if(ok)turn=false;break;
            }
            check(r==(ok?Result::ok:Result::denied));
            std::array<uint64_t,2> expected{0,1};++expected[node];if(phase)++expected[1-node];
            check(l.snapshot()==expected&&l.location(0)==node);++checkpoints;
        }++histories;
    }
    // Capacity denial, pin after turn exit, stale ticket and offline cleanup.
    Ledger constrained(1,2);Ticket t{},next{};
    check(constrained.prepare(1,t)==Result::denied);
    check(constrained.authority(0,0)==Result::ok&&constrained.authority(0,2)==Result::ok&&constrained.authority(0,1)==Result::ok);
    check(constrained.prepare(0,t)==Result::denied&&constrained.authority(0,3)==Result::ok);
    check(constrained.prepare(0,t)==Result::ok&&constrained.cancel(t)==Result::ok);
    check(constrained.prepare(0,next)==Result::ok&&next.epoch==t.epoch+1&&constrained.copied(t)==Result::denied);
    check(constrained.copied(next)==Result::ok&&constrained.set_online(1,false)==Result::ok&&constrained.publish(next)==Result::denied);
    check(constrained.set_online(1,true)==Result::ok&&constrained.publish(next)==Result::ok);
    check(constrained.set_online(0,false)==Result::ok&&constrained.drain(next)==Result::ok&&constrained.drain(next)==Result::denied);
    check(constrained.snapshot()==std::array<uint64_t,2>{0,2});
    Ledger final(2,2,UINT64_MAX-1);check(final.prepare(0,t)==Result::ok&&t.epoch==UINT64_MAX&&final.cancel(t)==Result::ok&&final.prepare(0,next)==Result::denied);
    unsigned races=0;
    for(unsigned i=0;i<1000;++i){Ledger l(2,2);Ticket a{},b{};check(l.prepare(0,a)==Result::ok&&l.prepare(1,b)==Result::ok);
        check(l.copied(a)==Result::ok&&l.copied(b)==Result::ok);std::atomic<unsigned> wins{0};
        std::thread p([&]{if(retry([&]{return l.publish(a);})==Result::ok){++wins;check(retry([&]{return l.drain(a);})==Result::ok);}});
        std::thread c([&]{if(retry([&]{return l.cancel(a);})==Result::ok)++wins;});
        std::thread peer([&]{check(retry([&]{return l.publish(b);})==Result::ok);check(retry([&]{return l.drain(b);})==Result::ok);});
        p.join();c.join();peer.join();check(wins==1);auto q=l.snapshot();check(q[0]+q[1]==2&&q[0]<=2&&q[1]<=2);++races;
    }
    std::cout<<"migration_histories="<<histories<<" checkpoints="<<checkpoints<<" terminal_races="<<races<<'\n';
}
