// Host-only reference: three trusted publisher owners, domain-scoped operations, one consumer, one admitted slot.
#include <array>
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <thread>
using W=std::uint64_t;
constexpr unsigned N=3,limit=4095;
enum Phase:unsigned {idle,waiting,queued,active,revoked,done,cancelled};
struct State {std::array<unsigned,N> epoch{},phase{},order{};bool closed=false;unsigned domain=1;};
struct Ticket {unsigned owner=0,epoch=0,domain=0;};
void check(bool b){if(!b)std::abort();}
W pack(State s){W w=(W(s.closed)<<57)|(W(s.domain)<<36);for(unsigned i=0;i<N;i++)w|=(W(s.epoch[i])<<(12*i))|(W(s.phase[i])<<(48+3*i))|(W(s.order[i])<<(58+2*i));return w;}
State unpack(W w){State s;s.domain=unsigned((w>>36)&limit);s.closed=(w>>57)&1;for(unsigned i=0;i<N;i++){s.epoch[i]=unsigned((w>>(12*i))&limit);s.phase[i]=unsigned((w>>(48+3*i))&7);s.order[i]=unsigned((w>>(58+2*i))&3);}return s;}
void audit(State s){check(s.domain&&s.domain<=limit);unsigned pending=0,live=0,seen=0;for(unsigned i=0;i<N;i++){check(s.phase[i]<=cancelled);pending+=s.phase[i]==queued||s.phase[i]==waiting;live+=s.phase[i]==active||s.phase[i]==revoked;check(s.epoch[i]<=limit);}
 check(live<=1);for(unsigned j=0;j<N;j++){unsigned v=s.order[j];if(j<pending){check(v>0&&v<=N&&!(seen&(1u<<(v-1))));seen|=1u<<(v-1);check(s.phase[v-1]==(j==0?queued:waiting));}else check(v==0);}if(s.closed){check(!pending);for(auto p:s.phase)check(p!=active);}}
void promote(State& s){for(unsigned j=0;j<N&&s.order[j];j++)s.phase[s.order[j]-1]=j==0?queued:waiting;}
void erase(State& s,unsigned i){unsigned j=0;while(j<N&&s.order[j]!=i+1)j++;check(j<N);for(;j+1<N;j++)s.order[j]=s.order[j+1];s.order[N-1]=0;promote(s);}
bool exact(State s,Ticket t){return t.domain==s.domain&&t.owner<N&&t.epoch&&s.epoch[t.owner]==t.epoch;}
class Ledger {
 std::atomic<W> word{pack(State{})};
 template<class F> bool change(F f){W old=word.load(std::memory_order_acquire);for(;;){State s=unpack(old);if(!f(s))return false;audit(s);W next=pack(s);check(next!=old);if(word.compare_exchange_weak(old,next,std::memory_order_acq_rel,std::memory_order_acquire)){word.notify_all();return true;}}}
public:
 Ticket submit(unsigned domain,unsigned i){Ticket out{};bool ok=change([&](State& s){if(domain!=s.domain||i>=N||s.closed||s.phase[i]!=idle||s.epoch[i]==limit)return false;out={i,++s.epoch[i],s.domain};unsigned j=0;while(j<N&&s.order[j])j++;check(j<N);s.order[j]=i+1;promote(s);return true;});return ok?out:Ticket{};}
 bool cancel(Ticket t){return change([&](State& s){if(!exact(s,t))return false;auto& p=s.phase[t.owner];if(p==waiting||p==queued){erase(s,t.owner);p=cancelled;return true;}if(p==active){p=revoked;return true;}return false;});}
 Ticket take(unsigned domain){Ticket out{};bool ok=change([&](State& s){if(domain!=s.domain||s.closed||!s.order[0])return false;for(auto p:s.phase)if(p==active||p==revoked)return false;unsigned i=s.order[0]-1;erase(s,i);s.phase[i]=active;out={i,s.epoch[i],s.domain};return true;});return ok?out:Ticket{};}
 bool finish(Ticket t){return change([&](State& s){if(!exact(s,t))return false;auto& p=s.phase[t.owner];if(p!=active&&p!=revoked)return false;p=p==active?done:cancelled;return true;});}
 bool collect(Ticket t){return change([&](State& s){if(!exact(s,t))return false;auto& p=s.phase[t.owner];if(p!=done&&p!=cancelled)return false;p=idle;return true;});}
 void close(unsigned domain){change([&](State& s){if(domain!=s.domain||s.closed)return false;s.closed=true;for(auto& p:s.phase){if(p==queued||p==waiting)p=cancelled;else if(p==active)p=revoked;}s.order={};return true;});}
 Ticket await_take(unsigned domain){for(;;){W old=word.load(std::memory_order_acquire);if(auto t=take(domain);t.epoch)return t;auto s=unpack(old);if(s.domain!=domain||s.closed)return {};word.wait(old,std::memory_order_acquire);}}
 unsigned await_collect(Ticket t){for(;;){W old=word.load(std::memory_order_acquire);auto s=unpack(old);if(!exact(s,t))return idle;unsigned p=s.phase[t.owner];if(p==idle)return idle;if(p==done||p==cancelled){check(collect(t));return p;}word.wait(old,std::memory_order_acquire);}}
 bool rotate(unsigned domain){return change([&](State& s){if(s.domain!=domain||!s.closed||s.domain==limit)return false;for(auto p:s.phase)if(p!=idle)return false;unsigned next=s.domain+1;s=State{};s.domain=next;return true;});}
 bool lock_free() const {return word.is_lock_free();}
};
int main(){
 // Same owner and epoch, distinct live domain. Exercise stale operations in
 // queued, active and terminal phases, and reject rotation with writer debt.
 {Ledger edge;auto old=edge.submit(1,0);edge.close(1);check(edge.await_collect(old)==cancelled&&edge.rotate(1));
  auto now=edge.submit(2,0);check(now.epoch==old.epoch&&!edge.cancel(old)&&!edge.take(1).epoch);
  check(edge.take(2).epoch==now.epoch&&!edge.finish(old));edge.close(1);edge.close(2);check(!edge.rotate(2));
  check(edge.finish(now)&&!edge.collect(old)&&!edge.rotate(2));check(edge.await_collect(now)==cancelled&&edge.rotate(2));}
 Ledger q;check(q.lock_free());Ticket previous{};unsigned completed=0,canceled=0;
 for(unsigned d=1;d<=128;d++){
  std::jthread consumer([&]{for(;;){auto t=q.await_take(d);if(!t.epoch)break;check(q.finish(t));}});
  std::array<Ticket,N> tickets{};std::array<std::jthread,N> producers;std::array<unsigned,N> results{};
  for(unsigned i=0;i<N;i++)producers[i]=std::jthread([&,i]{auto t=q.submit(d,i);check(t.epoch==1&&t.domain==d);tickets[i]=t;if(i==1)q.cancel(t);results[i]=q.await_collect(t);});
  for(auto& p:producers){p.join();}for(auto r:results){check(r==done||r==cancelled);completed+=r==done;canceled+=r==cancelled;}
  if(d>1){check(!q.cancel(previous)&&!q.finish(previous)&&!q.collect(previous));check(q.await_collect(previous)==idle);check(!q.submit(d-1,0).epoch&&!q.take(d-1).epoch);q.close(d-1);}
  auto witness=q.submit(d,0);check(witness.epoch==2);check(q.await_collect(witness)==done);
  previous=tickets[0];q.close(d);consumer.join();check(q.rotate(d));check(!q.rotate(d));
 }
 // Full domain range; closure cannot rotate while terminal receipts remain uncollected.
 for(unsigned d=129;d<=limit;d++){auto t=q.submit(d,0);check(t.epoch==1&&t.domain==d);q.close(d);check(!q.rotate(d));check(q.await_collect(t)==cancelled);check(q.rotate(d)==(d<limit));}
 check(!q.submit(limit,0).epoch&&!q.await_take(limit).epoch);check(completed+canceled==128*N);
 std::cout<<"threaded_domains=128 submissions="<<128*N<<" completed="<<completed<<" cancelled="<<canceled<<" domain_range="<<limit<<" exhausted=1\n";
}
