// Trusted serial host observation of the actual scoped allocation component.
#include "MultiPoolScopedAllocationV1.hpp"
#include <cstdio>
using L=atto_multi_pool_v1::Ledger<2,4>;
static void need(bool ok){if(!ok)std::abort();}
static void event(const char* kind,unsigned pool,unsigned n,L& l){
    auto u=l.used();std::printf("%s %u %u %llu %llu\n",kind,pool,n,(unsigned long long)u[0],(unsigned long long)u[1]);
}
struct Backing {
    L& l; unsigned fail,ordinal=0; std::array<void*,2> ptr{};std::array<unsigned,2> bytes{};
    void* allocate(std::size_t n) noexcept {
        need(ordinal<2);unsigned p=ordinal++;need(n==(p==0?8u:16u));
        if(fail==ordinal){event("X",p,unsigned(n),l);return nullptr;}
        auto* v=std::malloc(n);need(v!=nullptr);ptr[p]=v;bytes[p]=unsigned(n);
        auto* b=static_cast<volatile unsigned char*>(v);b[0]=42;b[n-1]=43;need(b[0]==42&&b[n-1]==43);
        event("A",p,unsigned(n),l);return v;
    }
    void release(void* v) noexcept {
        unsigned p=0;while(p<2&&ptr[p]!=v)++p;need(p<2&&v!=nullptr);
        event("B",p,bytes[p],l);std::free(v);ptr[p]=nullptr;event("F",p,bytes[p],l);bytes[p]=0;
    }
};
int main(){
    for(unsigned a=1;a<=8;++a)for(unsigned b=1;b<=8;++b)for(unsigned mode=0;mode<4;++mode){
        L l({a+8,b+16});auto peer=l.reserve({a,b});need(peer.has_value());
        std::printf("C %u %u %u\n",a,b,mode);Backing obs{l,mode};
        {
            atto_multi_pool_v1::ScopedAllocation<2,4,Backing> scope(l,obs,{mode==3?9u:8u,16u});
            need(scope.valid()==(mode==0));event("E",0,scope.valid(),l);
            if(scope.valid()){need(scope.data(0)==obs.ptr[0]&&scope.data(1)==obs.ptr[1]);}
            else need(!scope.data(0)&&!scope.data(1));
        }
        event("D",0,0,l);need(!obs.ptr[0]&&!obs.ptr[1]);need(l.used()==L::Counts{a,b});
        need(l.acknowledge_reclaim(*peer));event("S",0,0,l);need(l.used()==L::Counts{0,0});
    }
}
