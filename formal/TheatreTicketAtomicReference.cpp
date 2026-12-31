// Bounded packed atomic host reference. No payload, production runtime, or fairness claim.
#include <algorithm>
#include <array>
#include <atomic>
#include <barrier>
#include <cstdint>
#include <iostream>
#include <set>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>
using Word=std::uint32_t;
struct Slot {unsigned epoch=0,phase=0,mask=0;};
struct State {bool closed=false;std::array<unsigned,2> free{1,1};std::array<Slot,2> slots{};};
struct Action {std::string op;unsigned slot=0,epoch=0,arg=0;};
void require(bool b){if(!b)throw std::runtime_error("contract violation");}
Word pack(const State& s){Word w=unsigned(s.closed)|(s.free[0]<<1)|(s.free[1]<<2);for(unsigned i=0;i<2;i++){auto p=s.slots[i];w|=(p.epoch|(p.phase<<2)|(p.mask<<4))<<(3+6*i);}return w;}
State unpack(Word w){State s;s.closed=w&1;s.free={(w>>1)&1,(w>>2)&1};for(unsigned i=0;i<2;i++){auto p=w>>(3+6*i);s.slots[i]={p&3,(p>>2)&3,(p>>4)&3};}return s;}
std::string encode(State s){std::string r=std::to_string(s.closed)+","+std::to_string(s.free[0])+","+std::to_string(s.free[1]);for(auto p:s.slots)r+=","+std::to_string(p.epoch)+","+std::to_string(p.phase)+","+std::to_string(p.mask);return r;}
bool bit(unsigned m,unsigned i){return (m&(1u<<i))!=0;}
void invariant(State s){for(unsigned i=0;i<2;i++){unsigned d=0;for(auto p:s.slots)d+=bit(p.mask,i);require(s.free[i]<=1&&s.free[i]+d==1);auto p=s.slots[i];require(p.epoch<=2&&p.phase<=2&&((p.phase==0)==(p.mask==0)));}}
std::string apply(State& s,const Action& a){
 if(a.op=="close"){if(s.closed)return "REJECTED";s.closed=true;return "CLOSED";}
 if(a.slot>=2)return "REJECTED";
 auto& p=s.slots[a.slot];
 if(a.op=="reserve"){
  if(s.closed||p.phase||p.epoch>=2||a.arg<1||a.arg>3)return "REJECTED";
  for(unsigned i=0;i<2;i++)if(bit(a.arg,i)&&!s.free[i])return "REJECTED";
  p={p.epoch+1,1,a.arg};for(unsigned i=0;i<2;i++)if(bit(p.mask,i))--s.free[i];return "RESERVED";
 }
 if(p.epoch!=a.epoch)return "REJECTED";
 if(a.op=="commit"&&p.phase==1&&!s.closed){p.phase=2;return "COMMITTED";}
 if(a.op=="cancel"&&p.phase==1){for(unsigned i=0;i<2;i++)if(bit(p.mask,i))++s.free[i];p.phase=0;p.mask=0;return "CANCELLED";}
 if(a.op=="settle"&&p.phase==2&&a.arg<2&&bit(p.mask,a.arg)){++s.free[a.arg];p.mask&=~(1u<<a.arg);if(!p.mask)p.phase=0;return s.closed?"DISCARDED":"DELIVERED";}
 return "REJECTED";
}
struct Ledger {
 std::atomic<Word> word{pack(State{})};
 std::string run(const Action& a){Word old=word.load(std::memory_order_acquire);for(;;){State t=unpack(old);auto r=apply(t,a);invariant(t);Word next=pack(t);if(r=="REJECTED"){require(next==old);return r;}if(word.compare_exchange_weak(old,next,std::memory_order_acq_rel,std::memory_order_acquire))return r;}}
};
void differential(){std::vector<Action> actions{{"close"}};for(unsigned i=0;i<2;i++){for(unsigned m=1;m<=3;m++)actions.push_back({"reserve",i,0,m});for(unsigned e=1;e<=3;e++){for(auto op:{"commit","cancel","recycle"})actions.push_back({op,i,e});for(unsigned j=0;j<2;j++)actions.push_back({"settle",i,e,j});}}
 std::vector<Word> todo{pack(State{})};std::set<Word> seen{todo[0]};std::set<std::string> rows;Ledger l;
 for(std::size_t i=0;i<todo.size();i++){Word old=todo[i];for(auto a:actions){l.word.store(old,std::memory_order_relaxed);auto r=l.run(a);Word next=l.word.load(std::memory_order_acquire);require(pack(unpack(next))==next);rows.insert(encode(unpack(old))+"|"+a.op+","+std::to_string(a.slot)+","+std::to_string(a.epoch)+","+std::to_string(a.arg)+"|"+r+"|"+encode(unpack(next)));if(seen.insert(next).second)todo.push_back(next);}}
 require(seen.size()==226&&rows.size()==8362);for(const auto& row:rows)std::cout<<row<<'\n';}
struct Event {Action a;unsigned begin=0,end=0;std::string result;};
bool linear(State s,Word final,const std::array<Event,6>& events,unsigned used=0){if(used==63)return pack(s)==final;for(unsigned i=0;i<6;i++){if(bit(used,i))continue;bool allowed=true;for(unsigned j=0;j<6;j++)if(!bit(used,j)&&events[j].end<events[i].begin)allowed=false;if(!allowed)continue;State next=s;if(apply(next,events[i].a)==events[i].result&&linear(next,final,events,used|(1u<<i)))return true;}return false;}
void race(State init,const std::array<Action,6>& acts,unsigned rounds){Ledger l;require(l.word.is_lock_free());std::atomic<unsigned> clock{0};std::barrier gate(4);std::array<Event,6> events{};std::vector<std::jthread> threads;
 for(unsigned t=0;t<3;t++)threads.emplace_back([&,t]{for(unsigned n=0;n<rounds;n++){gate.arrive_and_wait();for(unsigned j=0;j<2;j++){unsigned i=t*2+j;events[i].a=acts[i];events[i].begin=clock.fetch_add(1);events[i].result=l.run(acts[i]);events[i].end=clock.fetch_add(1);}gate.arrive_and_wait();}});
 for(unsigned n=0;n<rounds;n++){l.word.store(pack(init),std::memory_order_relaxed);clock.store(0);gate.arrive_and_wait();gate.arrive_and_wait();Word w=l.word.load(std::memory_order_acquire);invariant(unpack(w));require(linear(init,w,events));}}
int main(int argc,char** argv){if(argc==2&&std::string(argv[1])=="--differential"){differential();return 0;}constexpr unsigned n=2000;State reserved;require(apply(reserved,{"reserve",0,0,3})=="RESERVED");State committed=reserved;require(apply(committed,{"commit",0,1})=="COMMITTED");
 race(reserved,{{{"commit",0,1},{"settle",0,1,0},{"cancel",0,1},{"reserve",0,0,1},{"close"},{"settle",0,1,1}}},n);
 race(committed,{{{"settle",0,1,0},{"settle",0,1,0},{"settle",0,1,1},{"reserve",0,0,2},{"close"},{"cancel",0,2}}},n);
 race(State{},{{{"reserve",0,0,3},{"commit",0,1},{"reserve",1,0,1},{"cancel",1,1},{"close"},{"cancel",0,1}}},n);
 std::cout<<"lock_free_word=1 profiles=3 histories="<<3*n<<" operations="<<18*n<<'\n';}
