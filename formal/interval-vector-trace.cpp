// Per-thread event buffers and atomic sequence only: no observer mutex.
#include "MultiPoolReservationLedgerV1.hpp"
#include <atomic>
#include <barrier>
#include <cstdio>
#include <algorithm>
#include <thread>
#include <vector>
using L=atto_multi_pool_v1::Ledger<2,2>;
struct Event {unsigned seq,owner; char kind; unsigned p,v;};
static void need(bool b){if(!b)std::abort();}
int main(){
 for(unsigned n:{2u,3u,4u})for(unsigned a:{0u,1u,2u,4u})for(unsigned b:{0u,1u,2u,4u})for(unsigned round=0;round<4;++round){
  L ledger({8*a,16*b});std::atomic<unsigned> seq{0};std::barrier start(static_cast<std::ptrdiff_t>(n));
  std::vector<std::vector<Event>> logs(n);std::vector<std::thread> threads;
  for(unsigned id=0;id<n;++id)threads.emplace_back([&,id]{
   auto& log=logs[id];log.reserve(12);auto emit=[&](char k,unsigned p=0,unsigned v=0){log.push_back({seq.fetch_add(1)+1,id,k,p,v});};
   const unsigned x=4*(1+(id%2)),y=8*(1+((id+1)%2));
   start.arrive_and_wait();emit('I',x,y);std::this_thread::yield();auto r=ledger.reserve({x,y});emit('R',0,r.has_value());
   if(!r)return;
   std::array<void*,2> ptr{};unsigned fail=(id+round)%3;
   for(unsigned p=0;p<2;++p){unsigned bytes=p==0?x:y;std::this_thread::yield();if(fail==p+1){emit('X',p,bytes);break;}
    ptr[p]=std::malloc(bytes);need(ptr[p]!=nullptr);auto* v=static_cast<volatile unsigned char*>(ptr[p]);v[0]=42;v[bytes-1]=43;need(v[0]==42&&v[bytes-1]==43);emit('A',p,bytes);
   }
   for(unsigned p=0;p<2;++p)if(ptr[p]){std::free(ptr[p]);emit('F',p,p==0?x:y);std::this_thread::yield();}
   emit('S');std::this_thread::yield();bool ok=ledger.acknowledge_reclaim(*r);emit('T',0,ok);need(ok);
   emit('S');ok=ledger.acknowledge_reclaim(*r);emit('T',0,ok);need(!ok);
  });
  for(auto& t:threads){t.join();}need(ledger.used()==L::Counts{0,0});
  std::vector<Event> all;for(auto& v:logs)all.insert(all.end(),v.begin(),v.end());std::sort(all.begin(),all.end(),[](auto a,auto b){return a.seq<b.seq;});
  std::printf("C %u %u %u %u\n",n,a,b,round);for(auto e:all)std::printf("%u %u %c %u %u\n",e.seq,e.owner,e.kind,e.p,e.v);std::puts("D");
 }
}
