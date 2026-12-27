#include "MultiPoolReservationLedgerV1.hpp"
#include <iostream>
#include <stdexcept>
using U=std::uint64_t;
using L=atto_multi_pool_v1::Ledger<2,1>;
void req(bool b){if(!b)throw std::runtime_error("boundary mismatch");}
int main(){
    constexpr std::array<U,7> V{0,1,2,0x7fffffffffffffffULL,0x8000000000000000ULL,~U{1},~U{0}};
    unsigned accepted=0,denied=0;
    for(U c0:V)for(U c1:V)for(U a0:V)for(U a1:V)for(unsigned mask=0;mask<4;mask++){
        L::Request r{mask&1?std::optional<U>{a0}:std::nullopt,mask&2?std::optional<U>{a1}:std::nullopt};
        U d0=r[0].value_or(0),d1=r[1].value_or(0);
        bool ok=mask!=0&&static_cast<unsigned __int128>(d0)<=c0&&static_cast<unsigned __int128>(d1)<=c1;
        L l({c0,c1});auto t=l.reserve(r);req(bool(t)==ok);req(l.used()==(ok?L::Counts{d0,d1}:L::Counts{}));
        if(ok){accepted++;req(!l.reserve({0,0}));req(l.acknowledge_reclaim(*t));req(!l.acknowledge_reclaim(*t));req(l.used()==L::Counts{});}else denied++;
    }
    std::cout<<"LEDGER_BOUNDARY_PASS accepted="<<accepted<<" denied="<<denied<<"\n";
}
