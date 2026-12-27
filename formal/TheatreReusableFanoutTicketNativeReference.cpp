// Independent C++17 host reference, not a production backend.
#include <array>
#include <cassert>
#include <iostream>
#include <set>
#include <vector>
struct Slot { int epoch=0, phase=0, mask=0; };
struct State { bool closed=false; std::array<int,2> free{1,1}; std::array<Slot,2> slots{}; };
enum Op { Close, Reserve, Commit, Cancel, Recycle, Settle };
enum Result { Rejected, Closed, Reserved, Committed, Cancelled, Delivered, Discarded };
struct Action { Op op; int slot=0, epoch=0, arg=0; };
using Key=std::array<int,9>;
Key key(const State& s){return {s.closed,s.free[0],s.free[1],s.slots[0].epoch,s.slots[0].phase,s.slots[0].mask,s.slots[1].epoch,s.slots[1].phase,s.slots[1].mask};}
int rank(const State& s){int n=0;for(auto p:s.slots) if(p.phase) n+=(p.phase==1)+(bool(p.mask&1))+(bool(p.mask&2));return n;}
Result apply(State& s,Action a){
 if(a.op==Close){if(s.closed)return Rejected;s.closed=true;return Closed;}
 auto& p=s.slots.at(a.slot);
 if(a.op==Reserve){
  if(s.closed||p.phase||p.epoch>=2||a.arg<1||a.arg>3)return Rejected;
  for(int i=0;i<2;++i)if((a.arg&(1<<i))&&!s.free[i])return Rejected;
  ++p.epoch;p.phase=1;p.mask=a.arg;
  for(int i=0;i<2;++i)if(p.mask&(1<<i))--s.free[i];
  return Reserved;
 }
 if(p.epoch!=a.epoch)return Rejected;
 if(a.op==Commit&&p.phase==1&&!s.closed){p.phase=2;return Committed;}
 if(a.op==Cancel&&p.phase==1){for(int i=0;i<2;++i)if(p.mask&(1<<i))++s.free[i];p.phase=0;p.mask=0;return Cancelled;}
 if(a.op==Settle&&p.phase==2&&a.arg>=0&&a.arg<2&&(p.mask&(1<<a.arg))){++s.free[a.arg];p.mask&=~(1<<a.arg);if(!p.mask)p.phase=0;return s.closed?Discarded:Delivered;}
 return Rejected;
}
void check(const State& s,const State& t,Action a,Result r){
 if(r==Rejected)assert(key(s)==key(t));
 if(s.closed&&r!=Rejected)assert(rank(t)<rank(s));
 if(a.op!=Close&&a.op!=Reserve&&r!=Rejected)assert(a.epoch==s.slots[a.slot].epoch);
 for(int i=0;i<2;++i){int debt=0;for(auto p:t.slots)debt+=bool(p.mask&(1<<i));assert(t.free[i]>=0&&t.free[i]<=1&&t.free[i]+debt==1);}
 for(int i=0;i<2;++i){auto p=t.slots[i];assert((p.phase==0)==(p.mask==0));assert(p.epoch>=s.slots[i].epoch&&p.epoch<=2);}
}
int main(){
 std::vector<Action> actions{{Close}};
 for(int i=0;i<2;++i){for(int m=1;m<=3;++m)actions.push_back({Reserve,i,0,m});for(int e=1;e<=3;++e){for(auto op:{Commit,Cancel,Recycle})actions.push_back({op,i,e});for(int j=0;j<2;++j)actions.push_back({Settle,i,e,j});}}
 std::vector<State> todo(1);std::set<Key> seen{key(todo[0])};int transitions=0,rejected=0,drains=0,maxRank=0;
 for(std::size_t i=0;i<todo.size();++i){State s=todo[i];int progress=0; if(rank(s)>maxRank)maxRank=rank(s);
  for(auto a:actions){State t=s;auto r=apply(t,a);check(s,t,a,r);++transitions;if(r==Rejected)++rejected;else if(s.closed){++drains;++progress;}if(seen.insert(key(t)).second)todo.push_back(t);}
  if(s.closed&&rank(s))assert(progress>0);
 }
 assert(seen.size()==226&&transitions==8362&&rejected==7817&&drains==148&&maxRank==4);
 std::cout<<"states="<<seen.size()<<" transitions="<<transitions<<" rejected="<<rejected<<" drains="<<drains<<" maxRank="<<maxRank<<'\n';
 // Read portable trace operations as whitespace-separated records, one case per reset.
 State s;int cases=0,steps=0;std::string op;while(std::cin>>op){if(op=="reset"){s=State{};++cases;continue;}int slot,epoch,arg,want;if(!(std::cin>>slot>>epoch>>arg>>want))return 2;Op code;if(op=="close")code=Close;else if(op=="reserve")code=Reserve;else if(op=="commit")code=Commit;else if(op=="cancel")code=Cancel;else if(op=="settle")code=Settle;else if(op=="recycle")code=Recycle;else return 2;State t=s;auto r=apply(t,{code,slot,epoch,arg});if(r!=want)return 3;check(s,t,{code,slot,epoch,arg},r);s=t;++steps;}
 std::cout<<"cases="<<cases<<" traceSteps="<<steps<<'\n';
}
