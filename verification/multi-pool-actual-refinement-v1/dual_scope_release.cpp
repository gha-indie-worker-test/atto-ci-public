// Two independent actual backing scopes, shared ledger, ordered free barriers.
// Host-only: no actor scheduler or operating-system page reclamation claim.
#include "MultiPoolScopedAllocationV1.hpp"
#include <barrier>
#include <cstdlib>
#include <iostream>
#include <stdexcept>
#include <thread>
using namespace atto_multi_pool_v1;
using L=Ledger<2,3>;
void require(bool b){if(!b)throw std::runtime_error("dual scope mismatch");}
struct Backing {
    std::barrier<>& entered;
    std::barrier<>& proceed;
    bool fail;
    unsigned attempts=0, frees=0;
    void* allocate(std::size_t n) noexcept {
        if(++attempts==2&&fail)return nullptr;
        return std::malloc(n);
    }
    void release(void* p) noexcept {
        if(frees==0){entered.arrive_and_wait();proceed.arrive_and_wait();}
        std::free(p);++frees;
    }
};
int main(){
    unsigned rounds=0;
    for(bool fa:{false,true})for(bool fb:{false,true})for(bool reverse:{false,true})for(int i=0;i<32;++i){
        L ledger({8,8});
        std::barrier ea(2),pa(2),eb(2),pb(2);
        Backing a{ea,pa,fa},b{eb,pb,fb};bool va=false,vb=false;
        std::thread ta([&]{ScopedAllocation<2,3,Backing> s(ledger,a,{3,5});va=s.valid();});
        ea.arrive_and_wait();
        std::thread tb([&]{ScopedAllocation<2,3,Backing> s(ledger,b,{5,3});vb=s.valid();});
        eb.arrive_and_wait();
        const auto both=ledger.used();
        const bool deny=!ledger.reserve({1,1});
        if(reverse){pb.arrive_and_wait();tb.join();}else{pa.arrive_and_wait();ta.join();}
        const auto remaining=ledger.used();
        const L::Counts expected=reverse?L::Counts{3,5}:L::Counts{5,3};
        bool third=false;L::Counts third_used{};
        {
            MallocBacking backing;
            ScopedAllocation<2,3> s(ledger,backing,reverse?L::Request{5,3}:L::Request{3,5});
            third=s.valid();third_used=ledger.used();
            if(third){auto* p=static_cast<unsigned char*>(s.data(0));p[0]=19;require(p[0]==19);}
        }
        const auto after_third=ledger.used();
        if(reverse){pa.arrive_and_wait();ta.join();}else{pb.arrive_and_wait();tb.join();}
        require(both==L::Counts{8,8}&&deny&&remaining==expected);
        require(third&&third_used==L::Counts{8,8}&&after_third==expected);
        require(va==!fa&&vb==!fb&&a.frees==(fa?1u:2u)&&b.frees==(fb?1u:2u));
        require(ledger.used()==L::Counts{});++rounds;
    }
    std::cout<<"DUAL_SCOPE_RELEASE_PASS rounds="<<rounds<<" release_orders=2 fault_pairs=4\n";
}
