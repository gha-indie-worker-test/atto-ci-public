// Three-operation sequentially consistent abstraction, not a runtime memory model.
#define LEASE_MODEL_NO_MAIN
#include "lease_state_model.cpp"
#undef LEASE_MODEL_NO_MAIN
#include <algorithm>
#include <cstdlib>

using Requests = std::array<Request,3>;
struct Worker { int phase=0, stamp=0, begin=0, end=0; Result out{}; };
struct Machine { State state; int stamp=0, tick=0, publications=0; std::array<Worker,3> w{}; };
struct Counts { std::uint64_t histories=0, bad=0, retries=0, exhausted=0; };
void require(bool x) { if(!x) std::abort(); }
// The reference budget permits two successful publications in capped mode.
Result reference(State s, Request r, int used, bool capped) {
  return capped && used==2 ? Result{false,s} : step(s,r);
}
bool linearizable(State s, const Requests& req, const Machine& m, bool capped) {
  std::array<int,3> order{0,1,2};
  do {
    bool ok=true; int used=0; State v=s;
    for(int i=0;i<3;++i) {
      for(int j=i+1;j<3;++j) if(m.w[order[j]].end<m.w[order[i]].begin) ok=false;
      auto r=reference(v,req[order[i]],used,capped);
      ok=ok && r.ok==m.w[order[i]].out.ok; used+=r.ok; v=r.state;
    }
    if(ok && v==m.state && used==m.publications) return true;
  } while(std::next_permutation(order.begin(),order.end()));
  return false;
}
// 0: monotone counter; 1: two-value wrapping counter; 2: cap at two publications;
// 3: ignore exhaustion in capped contract.
void explore(State start, const Requests& req, Machine m, int mode, Counts& c) {
  const bool capped=mode>=2;
  if(m.w[0].phase==2 && m.w[1].phase==2 && m.w[2].phase==2) {
    ++c.histories; c.bad+=!linearizable(start,req,m,capped); return;
  }
  for(int i=0;i<3;++i) {
    if(m.w[i].phase==2) continue;
    Machine next=m; auto& x=next.w[i]; ++next.tick;
    if(x.phase==0) {
      if(!x.begin) x.begin=next.tick;
      x.stamp=m.stamp; x.out=step(m.state,req[i]); x.phase=1;
    } else if(x.stamp!=m.stamp) {
      x.phase=0; ++c.retries;
    } else {
      if(x.out.ok && mode==2 && m.stamp==2) {
        x.out={false,m.state}; ++c.exhausted;
      }
      if(x.out.ok) {
        next.state=x.out.state; ++next.publications;
        next.stamp=mode==1 ? (m.stamp+1)%2 : m.stamp+1;
      }
      x.phase=2; x.end=next.tick;
    }
    require(next.tick<=12); // At most three retries for three operations.
    explore(start,req,next,mode,c);
  }
}
int main() {
  std::array<Counts,4> c{}; std::uint64_t states=0, triples=0;
  for(int w=0;w<=max_time;++w)for(int d=0;d<=max_time;++d)for(int e=0;e<=max_epoch;++e)for(bool settled:{false,true}) {
    State s{w,d,e,settled};
    if(!(s==State{0,0,0,false}) && !(e>0 && w>=e-1 && w<d)) continue;
    ++states;
    const std::array<Request,6> rs={{{Op::Claim,d,1,0},{Op::Claim,d+1,1,0},{Op::Renew,w,d+1,e},
      {Op::Renew,w,d+2,e},{Op::Complete,w,0,e},{Op::Complete,d+1,0,e+2}}};
    for(auto a:rs)for(auto b:rs)for(auto z:rs) {
      ++triples; for(int mode=0;mode<4;++mode) explore(s,{a,b,z},Machine{s},mode,c[mode]);
    }
  }
  require(c[0].bad==0 && c[0].retries>0 && c[1].bad>0);
  require(c[2].bad==0 && c[2].exhausted>0 && c[3].bad>0);
  std::cout<<"states="<<states<<" triples="<<triples<<'\n';
  for(int i=0;i<4;++i) std::cout<<"mode="<<i<<" histories="<<c[i].histories<<" non_linearizable="<<c[i].bad<<" retries="<<c[i].retries<<" exhausted="<<c[i].exhausted<<'\n';
}
