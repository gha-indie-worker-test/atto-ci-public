// Concurrent mutex reference and independent sequential history oracle.
// Not production compiler/runtime code. No external effects or persistence.
#include <array>
#include <atomic>
#include <barrier>
#include <cstdint>
#include <iostream>
#include <limits>
#include <mutex>
#include <stdexcept>
#include <thread>
#include <vector>
using U = std::uint64_t;
constexpr U Max = std::numeric_limits<U>::max();
struct State {
  U epoch=1, gen=0, used=0, owner=0;
  bool approval=true;
  bool operator==(const State&) const = default;
};
enum class Kind { Issue, Revoke, Admit, Release };
struct Op { Kind kind; U epoch=0, gen=0, owner=0, cost=0; };
struct Event { Op op; U start=0, end=0; bool ok=false; };
constexpr U Capacity=4;
void require(bool ok, const char* what) { if(!ok) throw std::runtime_error(what); }
class Ledger {
  std::mutex mu;
  State s;
  bool omit_generation;
public:
  explicit Ledger(State initial, bool mutant=false): s(initial), omit_generation(mutant) {}
  bool call(Op o) {
    std::lock_guard guard(mu);
    switch(o.kind) {
    case Kind::Issue:
      if(s.approval || s.epoch==Max) return false;
      ++s.epoch; s.approval=true; return true;
    case Kind::Revoke:
      s.approval=false; if(s.epoch!=Max) ++s.epoch; return true;
    case Kind::Admit:
      if(!s.approval || s.used || o.epoch!=s.epoch || o.gen!=s.gen || s.gen==Max || !o.owner || !o.cost || o.cost>Capacity-s.used) return false;
      s.approval=false; ++s.gen; s.owner=o.owner; s.used=o.cost; return true;
    case Kind::Release:
      if(!s.used || s.owner!=o.owner || (!omit_generation && o.gen!=s.gen)) return false;
      s.used=0; s.owner=0; return true;
    }
    throw std::runtime_error("bad operation");
  }
  State state() { std::lock_guard guard(mu); return s; }
};
// Functional sequential specification, deliberately independent of Ledger::call.
std::pair<State,bool> step(State before, Op o) {
  State after=before;
  if(o.kind==Kind::Issue && !before.approval && before.epoch<Max) {
    after.epoch=before.epoch+1; after.approval=true;
  } else if(o.kind==Kind::Revoke) {
    after.epoch=before.epoch==Max?Max:before.epoch+1; after.approval=false;
  } else if(o.kind==Kind::Admit && before.owner==0 && before.used==0 && before.approval &&
      o.epoch==before.epoch && o.gen==before.gen && before.gen<Max && o.owner>0 && o.cost>=1 && o.cost<=Capacity) {
    after={before.epoch,before.gen+1,o.cost,o.owner,false};
  } else if(o.kind==Kind::Release && before.owner!=0 && before.owner==o.owner && before.gen==o.gen) {
    after.used=0; after.owner=0;
  } else return {before,false};
  return {after,true};
}
bool linearizable(State s, const std::vector<Event>& h, State target, unsigned done=0) {
  if(done==(1u<<h.size())-1) return s==target;
  for(unsigned i=0;i<h.size();++i) {
    if(done&(1u<<i)) continue;
    bool ready=true;
    for(unsigned j=0;j<h.size();++j) if(!(done&(1u<<j)) && h[j].end<h[i].start) ready=false;
    if(!ready) continue;
    auto [next,ok]=step(s,h[i].op);
    if(ok==h[i].ok && linearizable(next,h,target,done|(1u<<i))) return true;
  }
  return false;
}
void concurrent(State initial, std::vector<Op> ops, unsigned rounds) {
  for(unsigned n=0;n<rounds;++n) {
    Ledger ledger(initial); std::atomic<U> seq{0};
    std::barrier gate(static_cast<std::ptrdiff_t>(ops.size()));
    std::vector<Event> h(ops.size()); std::vector<std::thread> workers;
    for(unsigned i=0;i<ops.size();++i) workers.emplace_back([&,i]{
      unsigned k=(i+n)%ops.size(); h[k].op=ops[k]; gate.arrive_and_wait();
      h[k].start=++seq; if((k+n)%2==0) std::this_thread::yield();
      h[k].ok=ledger.call(ops[k]); h[k].end=++seq;
    });
    for(auto& t:workers) t.join();
    require(linearizable(initial,h,ledger.state()),"nonlinearizable history");
  }
}
void same_owner_reuse(bool mutant) {
  State initial{}; Ledger ledger(initial,mutant); std::vector<Event> h;
  const std::array<Op,5> ops={Op{Kind::Admit,1,0,1,2},Op{Kind::Release,0,1,1},Op{Kind::Issue},Op{Kind::Admit,2,1,1,3},Op{Kind::Release,0,1,1}};
  U clock=0; for(auto o:ops){Event e{o,++clock,0,false};e.ok=ledger.call(o);e.end=++clock;h.push_back(e);}
  require(linearizable(initial,h,ledger.state())!=mutant,"stale release mutation not distinguished");
}
int main() {
  using K=Kind;
  constexpr unsigned R=256;
  concurrent({},{{K::Admit,1,0,1,2},{K::Admit,1,0,2,3},{K::Revoke},{K::Issue},{K::Release,0,1,1},{K::Release,0,1,1}},R);
  concurrent({1,1,2,1,false},{{K::Release,0,1,1},{K::Release,0,1,1},{K::Issue},{K::Admit,2,1,1,3},{K::Revoke},{K::Release,0,2,1}},R);
  concurrent({Max-1,Max-1,0,0,true},{{K::Admit,Max-1,Max-1,1,4},{K::Admit,Max-1,Max-1,2,1},{K::Revoke},{K::Issue},{K::Release,0,Max,1},{K::Release,0,Max-1,1}},R);
  same_owner_reuse(false); same_owner_reuse(true);
  std::cout<<3*R<<" concurrent histories, "<<3*R*6<<" operations, 2 serial histories; stale-generation mutant rejected\n";
}
