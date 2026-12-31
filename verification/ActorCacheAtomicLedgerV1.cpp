// Standalone native reference, not a production scheduler or hardware cache allocator.
// Two actor-owned slots; callers serialize each slot and own its release authority.
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <thread>

static void check(bool p) { if (!p) std::abort(); }
struct Ledger {
    std::atomic<uint64_t> word{0};
    const uint32_t cap, max_version;
    Ledger(uint32_t c, uint32_t v):cap(c),max_version(v) { check(c<=65535); }
    static uint32_t version(uint64_t w) { return uint32_t(w>>32); }
    static uint32_t slot(uint64_t w,unsigned i) { return uint32_t((w>>(16*i))&65535); }
    bool change(unsigned i, uint32_t amount, bool reserve) {
        if(i>=2 || !amount || amount>cap) return false;
        auto old=word.load(std::memory_order_acquire);
        for (;;) {
            const auto v=version(old), a=slot(old,0), b=slot(old,1), own=slot(old,i);
            const auto live=uint32_t(a!=0)+uint32_t(b!=0);
            check(v<=max_version && a+b<=cap && max_version-v>=live);
            if(v==max_version) return false;
            if(reserve) {
                if(own || amount>cap-a-b || max_version-v-live<2) return false;
            } else if(own!=amount) return false;
            const uint64_t mask=uint64_t(65535)<<(16*i);
            const auto next=(uint64_t(v+1)<<32)|((old&0xffffffffULL)&~mask)|
                (uint64_t(reserve?amount:0)<<(16*i));
            if(word.compare_exchange_weak(old,next,std::memory_order_acq_rel,std::memory_order_acquire)) return true;
        }
    }
};
int main() {
    unsigned cases=0;
    for(uint32_t cap=0;cap<=8;++cap) for(uint32_t max=0;max<=8;++max)
      for(uint32_t v=0;v<=max;++v) for(uint32_t a=0;a<=cap;++a)
      for(uint32_t b=0;b<=cap-a;++b) {
        const auto live=uint32_t(a!=0)+uint32_t(b!=0);
        if(max-v<live) continue;
        const uint64_t initial=(uint64_t(v)<<32)|(uint64_t(b)<<16)|a;
        for(unsigned i=0;i<2;++i) for(uint32_t n=0;n<=cap+1;++n) for(bool reserve:{false,true}) {
            Ledger l(cap,max); l.word.store(initial);
            const auto own=i?b:a;
            const bool expected=n>0 && n<=cap && v<max && (reserve?
                own==0 && uint64_t(a)+b+n<=cap && uint64_t(v)+live+2<=max:own==n);
            check(l.change(i,n,reserve)==expected);
            const auto w=l.word.load();
            if(!expected) check(w==initial);
            else {
                check(Ledger::version(w)==v+1);
                check(Ledger::slot(w,i)==(reserve?n:0));
                check(Ledger::slot(w,1-i)==(i?a:b));
            }
            ++cases;
        }
      }
    Ledger l(3,400000); std::atomic<unsigned> completed{0};
    auto run=[&](unsigned i){ for(unsigned k=0;k<50000;++k){
        while(!l.change(i,2,true)) std::this_thread::yield();
        check(l.change(i,2,false)); ++completed;
    }};
    std::thread a(run,0),b(run,1); a.join();b.join();
    check(completed==100000 && l.word.load()==(uint64_t(200000)<<32));
    Ledger end(3,UINT32_MAX); end.word.store(uint64_t(UINT32_MAX-2)<<32);
    check(end.change(0,3,true)); check(!end.change(1,1,true));
    check(end.change(0,3,false)); check(!end.change(0,1,true));
    check(end.word.load()==(uint64_t(UINT32_MAX)<<32));
    std::cout<<"exhaustive_cases="<<cases<<" concurrent_cycles="<<completed<<" lock_free="<<l.word.is_lock_free()<<'\n';
}
