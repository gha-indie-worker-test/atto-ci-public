// Two real native scopes, deterministic cross-thread callback interleavings.
#include "MultiPoolScopedAllocationV1.hpp"
#include <barrier>
#include <cstdio>
#include <memory>
#include <thread>
using L=atto_multi_pool_v1::Ledger<2,4>;
static void need(bool ok){if(!ok)std::abort();}
static void emit(const char* tag,unsigned p,unsigned n,L& l){
    auto u=l.used();std::printf("%s %u %u %llu %llu\n",tag,p,n,(unsigned long long)u[0],(unsigned long long)u[1]);
}
struct Backing {
    L& l; std::array<unsigned,2> amounts; unsigned fail=0,ordinal=0;
    std::barrier<>* gate=nullptr; std::array<void*,2> ptr{};
    void checkpoint(unsigned p,unsigned n){if(gate){emit("H",p,n,l);gate->arrive_and_wait();gate->arrive_and_wait();emit("J",p,n,l);}}
    void* allocate(std::size_t n) noexcept {
        need(ordinal<2);unsigned p=ordinal++;need(n==amounts[p]);checkpoint(p,unsigned(n));
        if(fail==ordinal){emit("X",p,unsigned(n),l);return nullptr;}
        auto* v=std::malloc(n);need(v!=nullptr);ptr[p]=v;
        auto* b=static_cast<volatile unsigned char*>(v);b[0]=42;b[n-1]=43;need(b[0]==(n==1?43:42)&&b[n-1]==43);
        emit(gate?"A":"pA",p,unsigned(n),l);return v;
    }
    void release(void* v) noexcept {
        unsigned p=0;while(p<2&&ptr[p]!=v)++p;need(p<2&&v!=nullptr);
        checkpoint(p,amounts[p]);emit(gate?"B":"pB",p,amounts[p],l);
        std::free(v);ptr[p]=nullptr;emit(gate?"F":"pF",p,amounts[p],l);checkpoint(p,amounts[p]);
    }
};
using Scope=atto_multi_pool_v1::ScopedAllocation<2,4,Backing>;
int main(){
    for(unsigned a=1;a<=8;++a)for(unsigned b=1;b<=8;++b)for(unsigned mode=0;mode<3;++mode){
        L l({a+9,b+17});std::barrier gate(2);std::printf("C %u %u %u\n",a,b,mode);
        Backing peer{l,{a,b}};auto scope=std::make_unique<Scope>(l,peer,L::Request{a,b});need(scope->valid());emit("pE",0,0,l);
        std::thread worker([&]{Backing subject{l,{8,16},mode,0,&gate};{
            Scope s(l,subject,{8,16});need(s.valid()==(mode==0));emit("E",0,s.valid(),l);
            if(s.valid())need(s.data(0)==subject.ptr[0]&&s.data(1)==subject.ptr[1]);
        }need(!subject.ptr[0]&&!subject.ptr[1]);emit("D",0,0,l);});
        unsigned checkpoints=mode==0?6u:mode==1?1u:4u;
        for(unsigned i=0;i<checkpoints;++i){
            gate.arrive_and_wait();scope.reset();need(!peer.ptr[0]&&!peer.ptr[1]);emit("pD",0,0,l);
            unsigned high=(i%2==0);peer.amounts={a+high,b+high};peer.ordinal=0;
            scope=std::make_unique<Scope>(l,peer,L::Request{a+high,b+high});need(scope->valid());emit("pE",0,0,l);
            need(!l.reserve({2,std::nullopt}));need(!l.reserve({std::nullopt,2}));emit("N",0,0,l);
            gate.arrive_and_wait();
        }
        worker.join();scope.reset();need(!peer.ptr[0]&&!peer.ptr[1]);emit("S",0,0,l);need(l.used()==L::Counts{0,0});
    }
}
