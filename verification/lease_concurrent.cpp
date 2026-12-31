// Bounded two-operation optimistic publication model; not a concrete runtime.
#define LEASE_MODEL_NO_MAIN
#include "lease_state_model.cpp"
#undef LEASE_MODEL_NO_MAIN
#include <cstdlib>

struct Worker { int phase=0, version=0, begin=-1, end=-1; Result observed{}; };
struct Machine { State state; int version=0; int tick=0; std::array<Worker,2> workers{}; };
struct Counts { std::uint64_t histories=0, bad=0, retries=0; };
void require(bool b) { if(!b) std::abort(); }
bool linearizable(State start, const std::array<Request,2>& req, const Machine& m) {
  for(int i=0;i<2;++i) {
    int j=1-i;
    if(m.workers[j].end<m.workers[i].begin) continue;
    auto first=step(start,req[i]); auto second=step(first.state,req[j]);
    if(first.ok==m.workers[i].observed.ok && second.ok==m.workers[j].observed.ok && second.state==m.state) return true;
  }
  return false;
}
// Mutants: 1 omit version validation, 2 return stale rejection, 3 omit version increment.
void explore(State start, const std::array<Request,2>& req, Machine m, int mutant, Counts& count) {
  if(m.workers[0].phase==2 && m.workers[1].phase==2) {
    ++count.histories; count.bad+=!linearizable(start,req,m); return;
  }
  for(int i=0;i<2;++i) {
    if(m.workers[i].phase==2) continue;
    Machine next=m; auto& x=next.workers[i]; ++next.tick;
    if(x.phase==0) {
      if(x.begin<0) x.begin=next.tick;
      x.version=m.version; x.observed=step(m.state,req[i]); x.phase=1;
    } else if(x.version!=m.version && mutant!=1 && !(mutant==2 && !x.observed.ok)) {
      x.phase=0; ++count.retries;
    } else {
      if(x.observed.ok) { next.state=x.observed.state; if(mutant!=3) ++next.version; }
      x.phase=2; x.end=next.tick;
    }
    require(next.tick<=6); // With two operations, at most one retry is possible.
    explore(start,req,next,mutant,count);
  }
}
int main() {
  std::array<Counts,4> results{}; std::uint64_t pairs=0, states=0;
  for(int w=0;w<=max_time;++w)for(int d=0;d<=max_time;++d)for(int e=0;e<=max_epoch;++e)for(bool settled:{false,true}) {
    State s{w,d,e,settled};
    if(!(s==State{0,0,0,false}) && !(e>0 && w>=e-1 && w<d)) continue;
    ++states;
    const std::array<Request,12> requests={{{Op::Claim,d,1,0},{Op::Claim,d-1,2,0},{Op::Claim,d,0,0},{Op::Claim,d+1,2,0},
      {Op::Renew,w,d+1,e},{Op::Renew,d,d+1,e},{Op::Renew,w,d,e},{Op::Renew,w,d+1,e-1},
      {Op::Complete,w,0,e},{Op::Complete,d,0,e},{Op::Complete,w,0,e-1},{Op::Complete,w-1,0,e}}};
    for(auto a:requests)for(auto b:requests) {
      ++pairs;
      for(int mutant=0;mutant<4;++mutant) explore(s,{a,b},Machine{s},mutant,results[mutant]);
    }
  }
  require(results[0].bad==0 && results[0].retries>0);
  require(results[1].bad>0 && results[3].bad>0);
  // A stale rejected response may linearize at its read, so do not require mutant 2 to fail.
  std::cout<<"states="<<states<<" pairs="<<pairs<<'\n';
  for(int i=0;i<4;++i) std::cout<<"variant="<<i<<" histories="<<results[i].histories<<" non_linearizable="<<results[i].bad<<" retries="<<results[i].retries<<'\n';
}
