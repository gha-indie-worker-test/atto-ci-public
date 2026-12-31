#include "PhysicalReservationLedgerV1.hpp"
#include <cassert>
#include <cstdio>
using L=atto_reservation_v1::Ledger<2>;
__extension__ using Wide=unsigned __int128;
int main(){
 constexpr auto max=std::numeric_limits<std::uint64_t>::max();
 constexpr std::array<std::uint64_t,5> caps{0,3,7,8,max};
 constexpr std::array<std::uint64_t,3> sizes{3,5,max};
 std::uint64_t steps=0,admissions=0,refunds=0,denied=0,foreign=0,stale=0,absent=0;
 for(auto cap:caps)for(unsigned trace=0;trace<32768;++trace){
  L l(cap),peer(1);auto outsider=peer.reserve(1);assert(outsider);
  std::array<std::optional<L::Receipt>,3> ids{};std::optional<L::Receipt> last;
  std::array<std::uint64_t,3> charges{};unsigned code=trace;
  for(unsigned depth=0;depth<5;++depth){
   unsigned op=code%8;code/=8;Wide total=0;unsigned live=0,free=3;
   for(unsigned i=0;i<3;++i){total+=charges[i];if(ids[i])++live;else if(free==3)free=i;}
   if(op<3){auto size=sizes[op];bool ok=live<2&&total+size<=cap;auto r=l.reserve(size);assert(bool(r)==ok);
    if(ok){assert(free<3);ids[free].emplace(std::move(*r));charges[free]=size;++admissions;}else ++denied;
   }else if(op<6){auto i=op-3;if(ids[i]){assert(l.acknowledge_reclaim(*ids[i]));last.emplace(std::move(*ids[i]));ids[i].reset();charges[i]=0;++refunds;}
    else{++absent;++denied;}
   }else{if(op==6||!last){assert(!l.acknowledge_reclaim(*outsider));++foreign;}else{assert(!l.acknowledge_reclaim(*last));++stale;}++denied;}
   total=0;for(auto x:charges)total+=x;assert(Wide(l.used())==total&&peer.used()==1);++steps;
  }
  for(auto& r:ids)if(r)assert(l.acknowledge_reclaim(*r));
  assert(l.used()==0&&peer.acknowledge_reclaim(*outsider));
 }
 assert(steps==819200&&admissions==124461&&refunds==30900&&denied==663839&&foreign==200396&&stale==4404);
 L l(max);auto a=l.reserve(std::uint64_t{1}<<63),b=l.reserve((std::uint64_t{1}<<63)-1);assert(a&&b&&l.used()==max&&!l.reserve(1));
 assert(l.acknowledge_reclaim(*a)&&l.used()==((std::uint64_t{1}<<63)-1)&&!l.acknowledge_reclaim(*a));assert(l.acknowledge_reclaim(*b)&&l.used()==0&&!l.reserve(0));
 std::printf("COMMON_LEDGER_ORACLE_PASS steps=%llu admissions=%llu refunds=%llu denied_model=%llu foreign=%llu stale=%llu absent_unavailable=%llu executed_operations=%llu\n",(unsigned long long)steps,(unsigned long long)admissions,(unsigned long long)refunds,(unsigned long long)denied,(unsigned long long)foreign,(unsigned long long)stale,(unsigned long long)absent,(unsigned long long)(steps-absent));
}
