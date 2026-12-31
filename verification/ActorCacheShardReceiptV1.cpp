// Standalone reference: static shard budget, one live lease per shard.
// Receipt IDs are trusted host data, not authentication; shard IDs never reused.
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <thread>
static void check(bool ok) { if (!ok) std::abort(); }
struct Receipt { uint64_t shard; uint32_t gen, amount; };
enum class Result { ok, denied, retry };
class Shard {
    std::atomic<uint64_t> state;
    const uint64_t id;
    const uint32_t cap;
    static uint64_t pack(uint32_t g,uint32_t a) { return (uint64_t(g)<<32)|a; }
public:
    Shard(uint64_t i,uint32_t c,uint32_t g=0):state(pack(g,0)),id(i),cap(c) { check(i!=0); }
    uint64_t snapshot() const { return state.load(std::memory_order_acquire); }
    Result reserve(uint32_t amount,Receipt& out) {
        out={0,0,0};
        auto old=snapshot(); const auto gen=uint32_t(old>>32);
        if (!amount||amount>cap||uint32_t(old)!=0||gen==UINT32_MAX) return Result::denied;
        if (!state.compare_exchange_strong(old,pack(gen+1,amount),std::memory_order_acq_rel,std::memory_order_acquire)) return Result::retry;
        out={id,gen+1,amount}; return Result::ok;
    }
    Result release(Receipt r) {
        if (r.shard!=id||!r.gen||!r.amount||r.amount>cap) return Result::denied;
        auto old=snapshot();
        if (old!=pack(r.gen,r.amount)) return Result::denied;
        return state.compare_exchange_strong(old,pack(r.gen,0),std::memory_order_acq_rel,std::memory_order_acquire)?Result::ok:Result::retry;
    }
};
int main() {
    uint64_t cases=0;
    for(uint32_t cap=0;cap<=8;++cap) for(uint32_t gen:{0u,1u,UINT32_MAX-1,UINT32_MAX})
      for(uint32_t n=0;n<=10;++n) {
        Shard s(1,cap,gen); Receipt r{99,99,99}; const auto before=s.snapshot();
        const bool valid=n>0&&n<=cap&&gen<UINT32_MAX;
        check((s.reserve(n,r)==Result::ok)==valid);
        if(!valid) { check(s.snapshot()==before&&r.shard==0&&r.gen==0&&r.amount==0); ++cases; continue; }
        check(r.shard==1&&r.gen==gen+1&&r.amount==n);
        const auto live=s.snapshot();
        for(uint64_t id:{0ULL,1ULL,2ULL}) for(uint32_t g:{0u,gen,r.gen,UINT32_MAX})
          for(uint32_t a=0;a<=10;++a) {
            if(id==1&&g==r.gen&&a==n) continue;
            check(s.release({id,g,a})==Result::denied&&s.snapshot()==live); ++cases;
          }
        check(s.release(r)==Result::ok); check(s.release(r)==Result::denied);
        if(r.gen<UINT32_MAX) { Receipt newer; check(s.reserve(n,newer)==Result::ok); check(s.release(r)==Result::denied); check(s.release(newer)==Result::ok); }
        else { Receipt denied; check(s.reserve(n,denied)==Result::denied); }
        ++cases;
      }
    Shard s(8,4); uint32_t races=0;
    for(unsigned k=0;k<1000;++k) {
        Receipt r; check(s.reserve(4,r)==Result::ok); std::atomic<unsigned> winners{0};
        auto release=[&]{ if(s.release(r)==Result::ok) ++winners; };
        std::thread a(release),b(release); a.join();b.join();check(winners==1); ++races;
    }
    Shard a(11,2),b(12,3); Receipt x,y;
    check(a.reserve(2,x)==Result::ok&&b.reserve(3,y)==Result::ok);
    check(a.release(y)==Result::denied&&b.release(x)==Result::denied);
    check(a.release(x)==Result::ok&&b.release(y)==Result::ok);
    std::cout<<"receipt_cases="<<cases<<" duplicate_release_races="<<races<<'\n';
}
