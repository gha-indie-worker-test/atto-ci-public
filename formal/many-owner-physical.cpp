// Test-only observation mutex serializes ledger calls and event snapshots.
#include "MultiPoolReservationLedgerV1.hpp"
#include <barrier>
#include <cstdio>
#include <cstdlib>
#include <thread>
#include <vector>
using L=atto_multi_pool_v1::Ledger<2,16>;
static void need(bool b){if(!b)std::abort();}
int main(){
 for(unsigned n:{4u,8u,16u,32u})for(unsigned a:{0u,1u,8u,32u})for(unsigned b:{0u,1u,8u,32u}){
  L l({8*a,16*b});std::mutex observe;std::barrier phase(static_cast<std::ptrdiff_t>(n));
  std::printf("C %u %u %u\n",n,a,b);
  auto event=[&](const char* tag,unsigned owner,unsigned pool,unsigned value){auto u=l.used();std::printf("%s %u %u %u %llu %llu\n",tag,owner,pool,value,(unsigned long long)u[0],(unsigned long long)u[1]);};
  std::vector<std::thread> workers;
  for(unsigned id=0;id<n;++id)workers.emplace_back([&,id]{
   phase.arrive_and_wait();
   auto r=[&]{std::lock_guard lock(observe);auto x=l.reserve({8,16});event("R",id,0,x.has_value());return x;}();
   phase.arrive_and_wait();
   std::array<void*,2> ptr{};
   if(r){for(unsigned p=0;p<2;++p){std::lock_guard lock(observe);unsigned bytes=p==0?8:16;
    if(id%3==p+1){event("X",id,p,bytes);break;}
    ptr[p]=std::malloc(bytes);need(ptr[p]!=nullptr);auto* v=static_cast<volatile unsigned char*>(ptr[p]);v[0]=42;v[bytes-1]=43;need(v[0]==42&&v[bytes-1]==43);event("A",id,p,bytes);
   }}
   phase.arrive_and_wait();
   if(r){for(unsigned p=0;p<2;++p)if(ptr[p]){std::lock_guard lock(observe);std::free(ptr[p]);ptr[p]=nullptr;event("F",id,p,p==0?8:16);}
    std::lock_guard lock(observe);need(l.acknowledge_reclaim(*r));event("S",id,0,0);need(!l.acknowledge_reclaim(*r));event("N",id,0,0);
   }
  });
  for(auto& t:workers){t.join();}need(l.used()==L::Counts{0,0});std::puts("D");
 }
}
