// Host component adapter, not production instrumentation. Single pool/slot.
#include "MultiPoolReservationLedgerV1.hpp"
#include <cstdlib>
#include <iostream>
#include <cstdint>
using L = atto_multi_pool_v1::Ledger<1,1>;
static void need(bool ok){if(!ok) std::abort();}
struct Observer {
    void* ptr=nullptr;
    unsigned charge=0, allocations=0, frees=0;
    void allocate(unsigned gen,unsigned n){
        need(!ptr && charge==0);
        ptr=std::malloc(n);need(ptr!=nullptr);
        charge=n;++allocations;
        auto* p=static_cast<volatile unsigned char*>(ptr);
        p[0]=42;p[n-1]=42;need(p[0]==42&&p[n-1]==42);
        std::cout<<"A reserve"<<gen<<' '<<gen<<' '<<charge<<'\n';
    }
    void release(unsigned gen){
        need(ptr && charge>0);
        std::free(ptr);ptr=nullptr;++frees;
        std::cout<<"F release"<<gen<<' '<<gen<<' '<<charge<<'\n';charge=0;
    }
};
int main(){
    for(unsigned n=1;n<=64;++n){
        L ledger({64});Observer obs;
        std::cout<<"C "<<n<<" 64\n";
        for(unsigned g=1;g<=2;++g){
            const unsigned charge=g==1?n:65-n;
            auto inv=[&](const char* k){std::cout<<"I "<<k<<g<<' '<<k<<' '<<g<<' '<<charge<<'\n';};
            auto ret=[&](const char* k,bool ok){std::cout<<"R "<<k<<g<<' '<<ok<<'\n';};
            inv("reserve");auto receipt=ledger.reserve({charge});need(receipt.has_value());
            need(ledger.used()==L::Counts{charge});obs.allocate(g,charge);ret("reserve",true);
            inv("retire"); // Adapter is the sole owner; no guest or pin API.
            need(obs.ptr!=nullptr);ret("retire",true);
            inv("release");obs.release(g);need(ledger.used()==L::Counts{charge});ret("release",true);
            inv("settle");need(ledger.acknowledge_reclaim(*receipt));need(ledger.used()==L::Counts{0});ret("settle",true);
            need(!ledger.acknowledge_reclaim(*receipt));
        }
        need(obs.ptr==nullptr&&obs.charge==0&&obs.allocations==2&&obs.frees==2);
        std::cout<<"S "<<obs.allocations<<' '<<obs.frees<<' '<<obs.charge<<' '<<ledger.used()[0]<<'\n';
    }
}
