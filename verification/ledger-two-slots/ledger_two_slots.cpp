#include "MultiPoolReservationLedgerV1.hpp"
#include <iostream>
#include <stdexcept>
using U=std::uint64_t;
using L=atto_multi_pool_v1::Ledger<2,2>;
using C=L::Counts;
void req(bool b){if(!b)throw std::runtime_error("two-slot mismatch");}
L::Request select(U a,U b,unsigned m){return {m&1?std::optional<U>{a}:std::nullopt,m&2?std::optional<U>{b}:std::nullopt};}
bool fits(C u,C d,C c,unsigned m){return m!=0&&static_cast<unsigned __int128>(u[0])+d[0]<=c[0]&&static_cast<unsigned __int128>(u[1])+d[1]<=c[1];}
int main(){
    constexpr std::array<U,5> V{0,1,2,0x8000000000000000ULL,~U{0}};
    unsigned histories=0,secondAccepted=0,both=0;
    for(U c0:V)for(U c1:V)for(U a0:V)for(U a1:V)for(U b0:V)for(U b1:V)for(unsigned m=0;m<4;m++)for(unsigned n=0;n<4;n++){
        C cap{c0,c1},zero{},x{m&1?a0:0,m&2?a1:0},y{n&1?b0:0,n&2?b1:0}; L l(cap);
        bool ok1=fits(zero,x,cap,m);auto t=l.reserve(select(a0,a1,m));req(bool(t)==ok1);
        C u=ok1?x:zero;req(l.used()==u);
        bool ok2=fits(u,y,cap,n);auto v=l.reserve(select(b0,b1,n));req(bool(v)==ok2);
        C w=ok2?C{u[0]+y[0],u[1]+y[1]}:u;req(l.used()==w);
        if(ok2)secondAccepted++;
        if(ok1&&ok2){both++;req(!l.reserve({0,0}));req(l.used()==w);}
        if((histories&1)==0){
            if(ok1){req(l.acknowledge_reclaim(*t));req(!l.acknowledge_reclaim(*t));req(l.used()==(ok2?y:zero));}
            if(ok2)req(l.acknowledge_reclaim(*v));
        }else{
            if(ok2){req(l.acknowledge_reclaim(*v));req(!l.acknowledge_reclaim(*v));req(l.used()==u);}
            if(ok1)req(l.acknowledge_reclaim(*t));
        }
        req(l.used()==zero);auto z=l.reserve({0,0});req(bool(z));
        if(t)req(!l.acknowledge_reclaim(*t));
        if(v)req(!l.acknowledge_reclaim(*v));
        req(l.acknowledge_reclaim(*z));req(l.used()==zero);histories++;
    }
    std::cout<<"LEDGER_TWO_SLOTS_PASS histories="<<histories<<" second_accepted="<<secondAccepted<<" both="<<both<<"\n";
}
