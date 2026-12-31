// Native host algorithm comparison only; not an allocator or timing benchmark.
#include <cassert>
#include <cstdint>
#include <iostream>
#include <string>
#include <vector>
#include <bit>
using Graph = std::vector<std::vector<std::size_t>>;
using Roots = std::vector<std::size_t>;
using Bits = std::vector<std::uint64_t>;
static bool has(const Bits& b, std::size_t i) { return (b.at(i/64) >> (i%64)) & 1; }
static void set(Bits& b, std::size_t i) { b.at(i/64) |= std::uint64_t{1} << (i%64); }
static std::size_t count(const Bits& b) { std::size_t n=0; for(auto w:b)n+=std::popcount(w); return n; }
static Bits mark(const Graph& g, const Roots& roots) {
  Bits live((g.size()+63)/64); Roots work;
  auto shade=[&](std::size_t i){assert(i<g.size());if(!has(live,i)){set(live,i);work.push_back(i);}};
  for(auto i:roots)shade(i);
  while(!work.empty()){auto i=work.back();work.pop_back();for(auto j:g[i])shade(j);}
  return live;
}
static Bits closure(const Graph& g,const Roots& roots){
  Bits live((g.size()+63)/64);for(auto i:roots)set(live,i);
  for(;;){auto next=live;for(std::size_t i=0;i<g.size();++i)if(has(live,i))for(auto j:g[i])set(next,j);if(next==live)return live;live=next;}
}
static Bits rc(const Graph& g,const Roots& roots){
  std::vector<std::size_t> refs(g.size()); Bits freed((g.size()+63)/64); Roots work;
  for(const auto& edges:g)for(auto j:edges){assert(j<g.size());++refs[j];}
  for(auto i:roots)++refs.at(i);
  for(std::size_t i=0;i<g.size();++i)if(!refs[i])work.push_back(i);
  while(!work.empty()){auto i=work.back();work.pop_back();assert(!has(freed,i));set(freed,i);for(auto j:g[i]){assert(refs[j]);if(--refs[j]==0)work.push_back(j);}}
  Bits retained((g.size()+63)/64);for(std::size_t i=0;i<g.size();++i)if(!has(freed,i))set(retained,i);return retained;
}
static void scenario(const std::string& name,const Graph& g,const Roots& roots,std::size_t expected_live,std::size_t expected_rc){
  auto live=mark(g,roots);assert(live==closure(g,roots));auto retained=rc(g,roots);
  Bits allocated((g.size()+63)/64);for(std::size_t i=0;i<g.size();++i)set(allocated,i);
  Bits garbage=allocated;for(std::size_t i=0;i<garbage.size();++i){garbage[i]&=~live[i];assert((retained[i]&live[i])==live[i]);}
  assert(count(live)==expected_live);assert(count(retained)==expected_rc);assert(count(garbage)+count(live)==g.size());
  // Single-region baseline can reset only when every root/pin is gone.
  const auto region=roots.empty()?0:g.size();
  std::cout<<name<<','<<g.size()<<','<<count(live)<<','<<count(retained)<<','<<region<<'\n';
}
int main(){
  std::cout<<"scenario,allocated,trace_retained,rc_retained,region_retained\n";
  scenario("empty",{}, {},0,0);
  scenario("acyclic_churn",{{1},{},{3},{}},{0},2,2);
  scenario("dead_cycle",{{1},{0},{}},{2},1,3);
  scenario("pinned_cycle",{{1},{0},{}},{0},2,2); // pin included in roots
  scenario("root_free_cycle",{{1},{0}},{},0,2);
  Graph chain(130);for(std::size_t i=0;i+1<chain.size();++i)chain[i].push_back(i+1);
  scenario("multiword_chain",chain,{64},66,66);
  scenario("multiword_reset",chain,{},0,0);
  chain.back().push_back(64);scenario("multiword_cycle",chain,{},0,66);
}
