// Host reference: trusted single writer and one owner per reader receipt.
// No external ticket authentication, arbitrary duplicate-owner calls, or runtime qualification.
#include <array>
#include <atomic>
#include <barrier>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <thread>
using W=std::uint64_t;
constexpr unsigned limit=(1u<<20)-1, readers=8;
struct State {unsigned domain=1,epoch=0,phase=0,issued=0,pins=0;bool closed=false,revoked=false;};
struct Ticket {unsigned domain=0,epoch=0;};
constexpr W pack(State s){return W(s.domain)|(W(s.epoch)<<20)|(W(s.phase)<<40)|(W(s.closed)<<42)|(W(s.revoked)<<43)|(W(s.issued)<<44)|(W(s.pins)<<52);}
constexpr State unpack(W w){return {unsigned(w&limit),unsigned((w>>20)&limit),unsigned((w>>40)&3),unsigned((w>>44)&255),unsigned((w>>52)&255),bool((w>>42)&1),bool((w>>43)&1)};}
void check(bool b){if(!b)std::abort();}
void invariant(State s){check(s.domain>0&&s.phase<=2&&!(s.pins&~s.issued)&&(!s.revoked||s.phase==1)&&(s.phase==2||(!s.issued&&!s.pins)));}
enum class Op { reserve,cancel,finish,pin,release,close,retire,rotate };
enum class R { rejected,ok,aborted };
struct Action {Op op;Ticket t{};unsigned i=0;};
struct Outcome {R r;Ticket t{};};
Outcome step(State& s,Action a,unsigned max_epoch,unsigned max_domain){
 auto exact=[&]{return a.t.domain==s.domain&&a.t.epoch==s.epoch;};
 auto clear=[&]{s.phase=s.issued=s.pins=0;s.revoked=false;};
 switch(a.op){
 case Op::reserve: if(s.closed||s.phase||s.epoch>=max_epoch)break; ++s.epoch;s.phase=1;return {R::ok,{s.domain,s.epoch}};
 case Op::close: if(s.closed)break;s.closed=true;if(s.phase==1)s.revoked=true;return {R::ok};
 case Op::rotate: if(!s.closed||s.phase||s.domain>=max_domain)break; ++s.domain;s.epoch=0;s.closed=false;return {R::ok};
 case Op::cancel: if(!exact()||s.phase!=1||s.revoked)break;s.revoked=true;return {R::ok};
 case Op::finish: if(!exact()||s.phase!=1)break;if(s.closed||s.revoked){clear();return {R::aborted};}s.phase=2;return {R::ok};
 case Op::pin: if(a.i>=readers||!exact()||s.closed||s.phase!=2||(s.issued&(1u<<a.i)))break;s.issued|=1u<<a.i;s.pins|=1u<<a.i;return {R::ok};
 case Op::release: if(a.i>=readers||!exact()||s.phase!=2||!(s.pins&(1u<<a.i)))break;s.pins&=~(1u<<a.i);return {R::ok};
 case Op::retire: if(!exact()||s.phase!=2||s.pins||(!s.closed&&s.issued!=255))break;clear();return {R::ok};
 }return {R::rejected};
}
struct Ledger {
 std::atomic<W> state{pack(State{})};std::array<W,8> payload{};
 Outcome run(Action a,unsigned max_epoch=limit,unsigned max_domain=limit){W old=state.load(std::memory_order_acquire);for(;;){State s=unpack(old);auto out=step(s,a,max_epoch,max_domain);invariant(s);W next=pack(s);if(out.r==R::rejected){check(next==old);return out;}if(state.compare_exchange_weak(old,next,std::memory_order_acq_rel,std::memory_order_acquire))return out;}}
};
int main(){
 constexpr unsigned rounds=1000;Ledger l;check(l.state.is_lock_free());
 for(unsigned n=0;n<rounds;n++){
  auto old=l.run({Op::reserve}).t;check(old.domain==2*n+1&&old.epoch==1);std::barrier writer_gate(2);
  std::jthread w([&]{writer_gate.arrive_and_wait();writer_gate.arrive_and_wait();for(auto& x:l.payload)x=17;check(l.run({Op::finish,old}).r==R::aborted);});
  writer_gate.arrive_and_wait();check(l.run({Op::cancel,old}).r==R::ok);check(l.run({Op::close}).r==R::ok);check(l.run({Op::rotate}).r==R::rejected);writer_gate.arrive_and_wait();w.join();check(l.run({Op::rotate}).r==R::ok);
  auto t=l.run({Op::reserve}).t;check(t.domain==2*n+2&&t.epoch==1);check(l.run({Op::cancel,old}).r==R::rejected);
  for(unsigned i=0;i<8;i++)l.payload[i]=W(n)*8+i;
  check(l.run({Op::finish,t}).r==R::ok);
  std::barrier pinned(readers+1),release(readers+1);std::array<std::jthread,readers> th;
  for(unsigned j=0;j<readers;j++)th[j]=std::jthread([&,j]{check(l.run({Op::pin,t,j}).r==R::ok);pinned.arrive_and_wait();release.arrive_and_wait();for(unsigned i=0;i<8;i++)check(l.payload[i]==W(n)*8+i);check(l.run({Op::release,t,j}).r==R::ok);});
  pinned.arrive_and_wait();check(l.run({Op::close}).r==R::ok);check(l.run({Op::retire,t}).r==R::rejected);check(l.run({Op::rotate}).r==R::rejected);check(l.run({Op::release,old,0}).r==R::rejected);release.arrive_and_wait();for(auto& r:th)r.join();
  for(unsigned j=0;j<readers;j++)check(l.run({Op::release,t,j}).r==R::rejected);
  check(l.run({Op::retire,t}).r==R::ok); // quiescent: reopen next loop without reusing identity
  check(l.run({Op::rotate}).r==R::ok);
  // Two rotations per round, never manually reset live state.
 }
 // Quiescent test-only boundary injection, independent from threaded lifetime.
 Ledger edge;State s;s.domain=limit;s.epoch=limit-1;edge.state.store(pack(s));auto t=edge.run({Op::reserve}).t;check(t.epoch==limit);check(edge.run({Op::cancel,t}).r==R::ok);check(edge.run({Op::finish,t}).r==R::aborted);check(edge.run({Op::reserve}).r==R::rejected);check(edge.run({Op::close}).r==R::ok);check(edge.run({Op::rotate}).r==R::rejected);
 std::cout<<"rounds="<<rounds<<" reader_lifetimes="<<rounds*readers<<" payload_words="<<rounds*readers*8<<" rotations="<<rounds*2<<" terminal_exhaustion=1\n";
}
