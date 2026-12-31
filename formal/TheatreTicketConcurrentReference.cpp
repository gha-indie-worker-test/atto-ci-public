// Independent mutex-linearized host reference; not an Atto runtime.
#include <array>
#include <barrier>
#include <iostream>
#include <mutex>
#include <set>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>
struct Slot { int epoch=0, phase=0, mask=0; };
struct State { bool closed=false; std::array<int,2> free{1,1}; std::array<Slot,2> slots{}; };
struct Action { std::string op; int slot=0, epoch=0, arg=0; };
using Key=std::array<int,9>;
Key key(const State& s){return {s.closed,s.free[0],s.free[1],s.slots[0].epoch,s.slots[0].phase,s.slots[0].mask,s.slots[1].epoch,s.slots[1].phase,s.slots[1].mask};}
std::string encode(const State& s){std::string out;for(int n:key(s)){if(!out.empty())out+=',';out+=std::to_string(n);}return out;}
void require(bool ok){if(!ok)throw std::runtime_error("contract violation");}
bool bit(int m,int i){return (m&(1<<i))!=0;}
int rank(const State& s){int n=0;for(auto p:s.slots)if(p.phase)n+=(p.phase==1)+bit(p.mask,0)+bit(p.mask,1);return n;}
std::string apply(State& s,const Action& a){
 if(a.op=="close"){if(s.closed)return "REJECTED";s.closed=true;return "CLOSED";}
 if(a.slot<0||a.slot>=2)return "REJECTED";
 auto& p=s.slots[a.slot];
 if(a.op=="reserve"){
  if(s.closed||p.phase||p.epoch>=2||a.arg<1||a.arg>3)return "REJECTED";
  for(int i=0;i<2;i++)if(bit(a.arg,i)&&!s.free[i])return "REJECTED";
  ++p.epoch;p.phase=1;p.mask=a.arg;for(int i=0;i<2;i++)if(bit(p.mask,i))--s.free[i];return "RESERVED";
 }
 if(p.epoch!=a.epoch)return "REJECTED";
 if(a.op=="commit"&&p.phase==1&&!s.closed){p.phase=2;return "COMMITTED";}
 if(a.op=="cancel"&&p.phase==1){for(int i=0;i<2;i++)if(bit(p.mask,i))++s.free[i];p.phase=0;p.mask=0;return "CANCELLED";}
 if(a.op=="settle"&&p.phase==2&&a.arg>=0&&a.arg<2&&bit(p.mask,a.arg)){++s.free[a.arg];p.mask&=~(1<<a.arg);if(!p.mask)p.phase=0;return s.closed?"DISCARDED":"DELIVERED";}
 return "REJECTED";
}
void check(const State& s,const State& t,const Action& a,const std::string& r){
 require(r!="REJECTED"||key(s)==key(t));require(!s.closed||r=="REJECTED"||rank(t)<rank(s));
 if(r!="REJECTED"&&a.op!="close"&&a.op!="reserve")require(a.epoch==s.slots[a.slot].epoch);
 for(int i=0;i<2;i++){int debt=0;for(auto p:t.slots)debt+=bit(p.mask,i);require(t.free[i]>=0&&t.free[i]<=1&&t.free[i]+debt==1);auto p=t.slots[i];require((p.phase==0)==(p.mask==0)&&p.epoch>=s.slots[i].epoch&&p.epoch<=2);}
}
void differential(){
 std::vector<Action> actions{{"close"}};for(int i=0;i<2;i++){for(int m=1;m<=3;m++)actions.push_back({"reserve",i,0,m});for(int e=1;e<=3;e++){for(auto op:{"commit","cancel","recycle"})actions.push_back({op,i,e,0});for(int j=0;j<2;j++)actions.push_back({"settle",i,e,j});}}
 std::vector<State> todo(1);std::set<Key> seen{key(todo[0])};std::set<std::string> rows;
 for(std::size_t i=0;i<todo.size();i++){State s=todo[i];for(const auto& a:actions){State t=s;auto r=apply(t,a);check(s,t,a,r);rows.insert(encode(s)+"|"+a.op+","+std::to_string(a.slot)+","+std::to_string(a.epoch)+","+std::to_string(a.arg)+"|"+r+"|"+encode(t));if(seen.insert(key(t)).second)todo.push_back(t);}}
 require(seen.size()==226&&rows.size()==8362);for(const auto& row:rows)std::cout<<row<<'\n';
}
struct Ledger { State s; std::mutex m; std::string run(const Action& a){std::lock_guard lock(m);State before=s;auto r=apply(s,a);check(before,s,a,r);return r;} };
// Both possible sequential orders are checked against each observed two-operation history.
void race(const State& initial,const Action& a,const Action& b,int rounds){
 Ledger ledger;std::barrier gate(3);std::string ra,rb;
 std::jthread left([&]{for(int i=0;i<rounds;i++){gate.arrive_and_wait();ra=ledger.run(a);gate.arrive_and_wait();}});
 std::jthread right([&]{for(int i=0;i<rounds;i++){gate.arrive_and_wait();rb=ledger.run(b);gate.arrive_and_wait();}});
 for(int i=0;i<rounds;i++){
  ledger.s=initial;gate.arrive_and_wait();gate.arrive_and_wait();
  State ab=initial,ba=initial;auto aa=apply(ab,a);auto bb=apply(ab,b);auto bfirst=apply(ba,b);auto asecond=apply(ba,a);
  require((ra==aa&&rb==bb&&key(ledger.s)==key(ab))||(ra==asecond&&rb==bfirst&&key(ledger.s)==key(ba)));
 }
}
int main(int argc,char** argv){
 if(argc==2&&std::string(argv[1])=="--differential"){differential();return 0;}
 constexpr int rounds=5000;State reserved;require(apply(reserved,{"reserve",0,0,3})=="RESERVED");State committed=reserved;require(apply(committed,{"commit",0,1})=="COMMITTED");State reused;require(apply(reused,{"reserve",0,0,1})=="RESERVED");require(apply(reused,{"cancel",0,1})=="CANCELLED");require(apply(reused,{"reserve",0,0,2})=="RESERVED");
 race(reserved,{"commit",0,1},{"cancel",0,1},rounds);
 race(reserved,{"commit",0,1},{"close"},rounds);
 race(committed,{"settle",0,1,0},{"settle",0,1,0},rounds);
 race(committed,{"settle",0,1,0},{"close"},rounds);
 race(reused,{"cancel",0,1},{"commit",0,2},rounds);
 race(State{},{"reserve",0,0,3},{"reserve",1,0,1},rounds);
 std::cout<<"race_profiles=6 histories="<<6*rounds<<" operations="<<12*rounds<<'\n';
}
