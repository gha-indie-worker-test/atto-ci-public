// Standalone checked inventory reference, not an Atto/Volucro runtime.
// Atomic single-threaded transitions; authenticated owner is an input assumption.
#include <array>
#include <cstdint>
#include <iostream>
#include <limits>
#include <stdexcept>
#include <string_view>
#include <vector>
using U=std::uint64_t;
using W=__uint128_t;
constexpr U MAX=std::numeric_limits<U>::max();
struct Slot { U cost=0, gen=0, owner=0; bool operator==(const Slot&)const=default; };
struct State { U cap,base,used; std::vector<Slot> slots; bool operator==(const State&)const=default; };
struct Op { bool reserve; std::size_t index; U gen,owner,amount; };
void require(bool v,const char* msg){if(!v)throw std::runtime_error(msg);}
// Independent wider arithmetic oracle. A maximum of 16 slots keeps this sum below 2^69.
bool oracle_valid(const State& s){
  W sum=s.base;
  for(auto x:s.slots){if((x.cost==0)!=(x.owner==0))return false;sum+=x.cost;}
  return sum<=s.cap && sum==s.used;
}
bool valid(const State& s,int mutant=0){
  if(s.base>s.cap)return false;
  U sum=mutant==1?0:s.base;
  for(std::size_t i=0;i<s.slots.size();++i){
    const auto x=s.slots[i];
    if((x.cost==0)!=(x.owner==0))return false;
    if(mutant==2&&i+1==s.slots.size())continue;
    if(mutant!=3&&x.cost>s.cap-sum)return false;
    sum+=x.cost;
  }
  return sum==s.used;
}
bool apply(State& s,Op o,int mutant=0){
  if(!valid(s)||o.index>=s.slots.size()||!o.owner)return false;
  auto& x=s.slots[o.index];
  if(mutant!=4&&x.gen!=o.gen)return false;
  if(o.reserve){
    if(x.cost||!o.amount||x.gen==MAX||o.amount>s.cap-s.used)return false;
    ++x.gen;x.owner=o.owner;x.cost=o.amount;s.used+=o.amount;return true;
  }
  if(!x.cost||x.owner!=o.owner)return false;
  if(mutant!=5)s.used-=x.cost;
  x.cost=0;x.owner=0;return true;
}
// Oracle recomputes every charge, rather than trusting incremental arithmetic.
bool oracle_apply(State& s,Op o){
  if(!oracle_valid(s)||o.index>=s.slots.size()||!o.owner)return false;
  State t=s;auto& x=t.slots[o.index];
  if(x.gen!=o.gen)return false;
  if(o.reserve){if(x.cost||!o.amount||x.gen==MAX)return false;x={o.amount,x.gen+1,o.owner};}
  else {if(!x.cost||x.owner!=o.owner)return false;x.cost=0;x.owner=0;}
  W sum=t.base;for(auto item:t.slots)sum+=item.cost;
  if(sum>t.cap)return false;
  t.used=static_cast<U>(sum);s=std::move(t);return true;
}
U seed=0x3c6ef372fe94f82bULL;
U rng(){seed^=seed<<13;seed^=seed>>7;seed^=seed<<17;return seed;}
int main(int argc,char** argv){
  const bool trace=argc==2&&std::string_view(argv[1])=="--trace";
  require(argc==1||trace,"unsupported argument");
  const std::array<U,9> values={0,1,2,3,7,MAX/2,MAX/2+1,MAX-1,MAX};
  U histories=0,calls=0,accepted=0,denied=0;
  for(std::size_t n=0;n<=16;++n)for(U cap:values)for(U base:values){
    if(base>cap)continue;
    State a{cap,base,base,std::vector<Slot>(n)}, b=a;
    for(std::size_t i=0;i<n;++i){a.slots[i].gen=i%3==0?MAX-1:0;b.slots[i]=a.slots[i];}
    ++histories;
    for(int k=0;k<256;++k){
      std::size_t idx=static_cast<std::size_t>(rng()%(n+1));
      Slot x=idx<n?a.slots[idx]:Slot{};
      Op o{(rng()&1)!=0,idx,(rng()%4)?x.gen:x.gen-1,(rng()%4&&x.owner)?x.owner:(rng()%3),values[rng()%values.size()]};
      State before=a;const bool v=apply(a,o),w=oracle_apply(b,o);
      require(v==w&&a==b&&valid(a)&&oracle_valid(a),"differential mismatch");
      require(v||a==before,"denial modified state");
      ++calls;if(v)++accepted;else ++denied;
      if(trace){
        const Slot after=idx<n?a.slots[idx]:Slot{};
        std::cout<<histories<<' '<<k<<' '<<o.reserve<<' '<<idx<<' '<<o.gen<<' '<<o.owner<<' '<<o.amount<<' '<<v<<' '<<a.used<<' '<<after.cost<<' '<<after.gen<<' '<<after.owner<<'\n';
      }
    }
  }
  require(accepted>0&&denied>0,"vacuous outcomes");
  // Concrete counterexamples for five independent defective variants.
  State base{10,3,0,{}};require(!valid(base)&&valid(base,1),"omitted base survived");
  State skip{10,0,0,{{2,1,1}}};require(!valid(skip)&&valid(skip,2),"skipped slot survived");
  State wrap{MAX,MAX,0,{{1,1,1}}};require(!valid(wrap)&&valid(wrap,3),"wrap survived");
  State stale{10,0,2,{{2,2,1}}};State old=stale;Op release{false,0,1,1,0};
  require(!apply(stale,release)&&stale==old&&apply(stale,release,4),"stale release survived");
  State lost{10,0,2,{{2,2,1}}};require(apply(lost,{false,0,2,1,0},5)&&!oracle_valid(lost),"lost refund survived");
  std::cout<<"INVENTORY_AGGREGATE_PASS histories="<<histories<<" operations="<<calls<<" accepted="<<accepted<<" denied="<<denied<<" mutants=5\n";
}
