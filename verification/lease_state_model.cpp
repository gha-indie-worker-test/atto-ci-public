#include <cassert>
#include <cstdint>
#include <iostream>
#include <array>
// Bounded abstract model, not a broker implementation or compiler refinement.
constexpr int max_time=7, max_epoch=3;
struct State { int watermark, deadline, epoch; bool settled; bool operator==(const State&) const = default; };
enum class Op { Claim, Renew, Complete };
struct Request { Op op; int now, arg, token; };
struct Result { bool ok; State state; };
// Mutation 1: inclusive expiry; 2: ignore generation; 3: clock rollback;
// 4: epoch wrap; 5: update watermark on failure; 6: no extension check.
Result step(State s, Request r, int mutant=0) {
  auto fail=[&]{State t=s; if(mutant==5 && r.now>=0 && r.now<=max_time)t.watermark=r.now;return Result{false,t};};
  if(r.now<0 || r.now>max_time || (mutant!=3 && r.now<s.watermark) || s.settled)return fail();
  State t=s;
  if(r.op==Op::Claim){
    if(r.now<s.deadline || r.arg<1 || r.arg>max_time-r.now || (s.epoch==max_epoch && mutant!=4))return fail();
    t.epoch=(s.epoch+1)%(max_epoch+1); t.deadline=r.now+r.arg;
  }else{
    if((mutant==1 ? r.now>s.deadline : r.now>=s.deadline) || r.token<1 || (mutant!=2 && r.token!=s.epoch))return fail();
    if(r.op==Op::Complete)t.settled=true;
    else {if((mutant!=6 && r.arg<=s.deadline)||r.arg>max_time||r.arg<=r.now)return fail();t.deadline=r.arg;}
  }
  t.watermark=r.now;return {true,t};
}
bool invariant(State s, Request r, Result v){
  auto t=v.state;
  if(!v.ok)return t==s;
  if(s.settled || r.now<s.watermark || r.now<0 || r.now>max_time || t.watermark!=r.now || t.epoch<0 || t.epoch>max_epoch || t.deadline<0 || t.deadline>max_time)return false;
  if(r.op==Op::Claim)return r.now>=s.deadline && r.arg>0 && r.arg<=max_time-r.now && s.epoch<max_epoch && t.epoch==s.epoch+1 && t.deadline==r.now+r.arg && !t.settled;
  if(r.now>=s.deadline || r.token<=0 || r.token!=s.epoch || t.epoch!=s.epoch)return false;
  if(r.op==Op::Complete)return t.settled && t.deadline==s.deadline;
  return !t.settled && t.deadline==r.arg && t.deadline>s.deadline;
}
#ifndef LEASE_MODEL_NO_MAIN
int main(){
  std::uint64_t states=0,cases=0,accepted=0;std::array<std::uint64_t,6> caught{};
  for(int w=0;w<=max_time;++w)for(int d=0;d<=max_time;++d)for(int e=0;e<=max_epoch;++e)for(bool settled:{false,true}){
    State s{w,d,e,settled};++states;
    for(Op op:{Op::Claim,Op::Renew,Op::Complete})for(int now=-1;now<=max_time+1;++now)for(int arg=-1;arg<=max_time+1;++arg)for(int token=-1;token<=max_epoch+1;++token){
      Request r{op,now,arg,token};++cases;auto v=step(s,r);assert(invariant(s,r,v));accepted+=v.ok;
      for(int m=1;m<=6;++m)caught[m-1]+=!invariant(s,r,step(s,r,m));
    }
  }
  // Two-step witnesses: reclaim invalidates earlier generation, settlement is terminal.
  State init{0,0,0,false};auto a=step(init,{Op::Claim,0,2,0});assert(a.ok);auto b=step(a.state,{Op::Claim,2,2,0});assert(b.ok);assert(!step(b.state,{Op::Complete,2,0,a.state.epoch}).ok);auto c=step(b.state,{Op::Complete,3,0,b.state.epoch});assert(c.ok);assert(!step(c.state,{Op::Claim,4,1,0}).ok);
  for(auto n:caught)assert(n>0);
  std::cout<<"states="<<states<<" transitions="<<cases<<" accepted="<<accepted<<" rejected="<<cases-accepted<<" mutants=";for(auto n:caught)std::cout<<n<<' ';std::cout<<"\n";
}
#endif
