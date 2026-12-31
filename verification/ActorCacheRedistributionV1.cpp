// Standalone atomic host reference, not a production scheduler or hardware cache API.
// Fixed ledger and two trusted actor slots. 10-bit capacities, 16-bit generations.
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <thread>
static void check(bool b) { if (!b) std::abort(); }
struct State { unsigned cap, a, b, g0, g1, online; };
static uint64_t pack(State s) {
    return uint64_t(s.cap) | (uint64_t(s.a)<<10) | (uint64_t(s.b)<<20) |
        (uint64_t(s.g0)<<30) | (uint64_t(s.g1)<<46) | (uint64_t(s.online)<<62);
}
static State unpack(uint64_t w) {
    return {unsigned(w&1023),unsigned((w>>10)&1023),unsigned((w>>20)&1023),
        unsigned((w>>30)&65535),unsigned((w>>46)&65535),unsigned(w>>62)};
}
enum class Op { reserve, release, transfer, offline, online };
enum class Result { ok, denied, retry };
class Ledger {
    std::atomic<uint64_t> state;
    const unsigned total;
public:
    Ledger(unsigned t, State s):state(pack(s)),total(t) {
        check(t<=1023 && s.cap<=t && s.a<=s.cap && s.b<=t-s.cap);
    }
    State snapshot() const { return unpack(state.load(std::memory_order_acquire)); }
    Result apply(Op op,unsigned i,unsigned n,unsigned receipt,unsigned& issued) {
        issued=0;
        if(i>1) return Result::denied;
        auto old=state.load(std::memory_order_acquire);
        auto s=unpack(old);
        unsigned& used=i?s.b:s.a;
        unsigned& gen=i?s.g1:s.g0;
        const unsigned cap=i?total-s.cap:s.cap;
        check(s.cap<=total && s.a<=s.cap && s.b<=total-s.cap);
        switch(op) {
            case Op::reserve:
                if(!(s.online&(1u<<i))||used||!n||n>cap||gen==65535) return Result::denied;
                used=n; ++gen; break;
            case Op::release:
                if(!n||!receipt||used!=n||gen!=receipt) return Result::denied;
                used=0; break;
            case Op::transfer:
                if(!n||n>cap-used) return Result::denied;
                s.cap=i?s.cap+n:s.cap-n; break;
            case Op::offline:s.online&=~(1u<<i);break;
            case Op::online:s.online|=1u<<i;break;
        }
        if(!state.compare_exchange_strong(old,pack(s),std::memory_order_acq_rel,std::memory_order_acquire)) return Result::retry;
        if(op==Op::reserve)issued=gen;
        return Result::ok;
    }
};
int main() {
    uint64_t cases=0;
    for(unsigned t=0;t<=4;++t) for(unsigned c=0;c<=t;++c)
      for(unsigned a=0;a<=c;++a) for(unsigned b=0;b<=t-c;++b)
      for(unsigned g0:{0u,1u,65534u,65535u}) for(unsigned g1:{0u,1u,65534u,65535u})
      for(unsigned mask=0;mask<4;++mask) {
        if((a&&!g0)||(b&&!g1)) continue;
        const State initial{c,a,b,g0,g1,mask};
        for(unsigned i=0;i<2;++i) for(unsigned n=0;n<=5;++n)
          for(unsigned r:{0u,1u,65534u,65535u}) for(Op op:{Op::reserve,Op::release,Op::transfer,Op::offline,Op::online}) {
            unsigned caps[2]={c,t-c},used[2]={a,b},gens[2]={g0,g1},online=mask;
            bool ok=false;unsigned expected_receipt=0;
            switch(op) {
                case Op::reserve:ok=(mask&(1u<<i))&&used[i]==0&&n>0&&n<=caps[i]&&gens[i]<65535;
                    if(ok){used[i]=n;expected_receipt=++gens[i];}break;
                case Op::release:ok=n>0&&r>0&&used[i]==n&&gens[i]==r;if(ok)used[i]=0;break;
                case Op::transfer:ok=n>0&&uint64_t(used[i])+n<=caps[i];if(ok){caps[i]-=n;caps[1-i]+=n;}break;
                case Op::offline:ok=true;online&=~(1u<<i);break;
                case Op::online:ok=true;online|=1u<<i;break;
            }
            Ledger l(t,initial);unsigned issued=99;
            check(l.apply(op,i,n,r,issued)==(ok?Result::ok:Result::denied));
            check(issued==expected_receipt);
            check(pack(l.snapshot())==pack({caps[0],used[0],used[1],gens[0],gens[1],online}));
            ++cases;
        }
      }
    // Three real concurrent threads, with bounded retries outside admission.
    Ledger l(4,{2,0,0,0,0,3});std::atomic<unsigned> completed[2]{};
    auto actor=[&](unsigned i){for(unsigned k=0;k<4000;++k){unsigned gen=0;
        if(l.apply(Op::reserve,i,1,0,gen)!=Result::ok)continue;
        unsigned out=0;Result r=Result::retry;
        for(unsigned retry=0;retry<100000&&r==Result::retry;++retry)r=l.apply(Op::release,i,1,gen,out);
        check(r==Result::ok);++completed[i];
    }};
    std::thread a(actor,0),b(actor,1),c([&]{for(unsigned k=0;k<4000;++k){unsigned out=0;
        (void)l.apply(Op::transfer,k&1,1,0,out);
        (void)l.apply(Op::offline,k&1,0,0,out);
        (void)l.apply(Op::online,k&1,0,0,out);
    }});
    a.join();b.join();c.join();auto end=l.snapshot();
    check(end.a==0&&end.b==0&&end.g0==completed[0]&&end.g1==completed[1]&&end.cap<=4);
    // Explicit deterministic offline/exhausted generation and stale release controls.
    Ledger edge(2,{2,0,0,65534,0,3});unsigned g=0,o=0;
    check(edge.apply(Op::reserve,0,1,0,g)==Result::ok&&g==65535);
    check(edge.apply(Op::offline,0,0,0,o)==Result::ok);
    check(edge.apply(Op::transfer,0,2,0,o)==Result::denied);
    check(edge.apply(Op::release,0,1,65534,o)==Result::denied);
    check(edge.apply(Op::release,0,1,g,o)==Result::ok);
    check(edge.apply(Op::transfer,0,2,0,o)==Result::ok);
    check(edge.apply(Op::online,0,0,0,o)==Result::ok);
    check(edge.apply(Op::reserve,0,1,0,o)==Result::denied);
    std::cout<<"redistribution_cases="<<cases<<" concurrent_attempts=20000 completed="<<completed[0]+completed[1]<<'\n';
}
