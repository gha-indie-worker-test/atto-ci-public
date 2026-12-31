#include "MultiPoolScopedAllocationV1.hpp"
#include <algorithm>
#include <array>
#include <cstdarg>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <iostream>
#include <vector>
using L=atto_multi_pool_v1::Ledger<2,2>;
static L ledger({248,1});
static unsigned char* backing=nullptr;
static std::vector<std::int64_t> output;
static void need(bool b){if(!b){std::fputs("native corpus mismatch\n",stderr);std::abort();}}
extern "C" int atto_growing_array_host_run(std::int64_t,std::int32_t,void*,std::uint64_t);
extern "C" void atto_sequence_print_i64(std::int64_t v){
 need(backing&&ledger.used()==L::Counts{248,1}&&output.size()<32);output.push_back(v);
}
extern "C" int __wrap_printf(const char* fmt,...){
 need(std::strcmp(fmt,"%lld\n")==0);va_list args;va_start(args,fmt);
 auto v=va_arg(args,long long);va_end(args);atto_sequence_print_i64(v);return 1;
}
struct Backing{
 void* allocate(std::size_t n) noexcept{
  need(n==248&&ledger.used()==L::Counts{248,1}&&!backing);
  backing=static_cast<unsigned char*>(std::malloc(n));need(backing);std::memset(backing,0xA5,n);return backing;
 }
 void release(void* p) noexcept{
  need(p==backing&&ledger.used()==L::Counts{248,1});
  need(std::all_of(backing,backing+248,[](auto b){return b==0;}));
  std::free(p);backing=nullptr;
 }
};
int main(){
 auto peer=ledger.reserve({std::nullopt,1});need(peer.has_value());Backing allocator;
 std::int64_t index;int budget;
 while(std::cin>>index>>budget){
  output.clear();int status;
  {atto_multi_pool_v1::ScopedAllocation<2,2,Backing> scope(ledger,allocator,{248,std::nullopt});
   need(scope.valid());status=atto_growing_array_host_run(index,budget,scope.data(0),248);}
  need(ledger.used()==L::Counts{0,1}&&!backing);
  std::cout<<status;for(auto v:output)std::cout<<' '<<v;std::cout<<'\n';
 }
 need(std::cin.eof());need(ledger.acknowledge_reclaim(*peer)&&ledger.used()==L::Counts{0,0});
}
