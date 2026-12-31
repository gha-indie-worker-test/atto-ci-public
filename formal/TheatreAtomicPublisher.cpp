// Host-only reference: three trusted publisher owners, one consumer, one admitted slot.
#include <array>
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <thread>
using W=std::uint64_t;
constexpr unsigned N=3,limit=65535;
enum Phase:unsigned {idle,waiting,queued,active,revoked,done,cancelled};
struct State {std::array<unsigned,N> epoch{},phase{},order{};bool closed=false;};
struct Ticket {unsigned owner=0,epoch=0;};
void check(bool b){if(!b)std::abort();}
W pack(State s){W w=W(s.closed)<<57;for(unsigned i=0;i<N;i++)w|=(W(s.epoch[i])<<(16*i))|(W(s.phase[i])<<(48+3*i))|(W(s.order[i])<<(58+2*i));return w;}
State unpack(W w){State s;s.closed=(w>>57)&1;for(unsigned i=0;i<N;i++){s.epoch[i]=unsigned((w>>(16*i))&65535);s.phase[i]=unsigned((w>>(48+3*i))&7);s.order[i]=unsigned((w>>(58+2*i))&3);}return s;}
void audit(State s){unsigned pending=0,live=0,seen=0;for(unsigned i=0;i<N;i++){check(s.phase[i]<=cancelled);pending+=s.phase[i]==queued||s.phase[i]==waiting;live+=s.phase[i]==active||s.phase[i]==revoked;check(s.epoch[i]<=limit);}
 check(live<=1);for(unsigned j=0;j<N;j++){unsigned v=s.order[j];if(j<pending){check(v>0&&v<=N&&!(seen&(1u<<(v-1))));seen|=1u<<(v-1);check(s.phase[v-1]==(j==0?queued:waiting));}else check(v==0);}if(s.closed){check(!pending);for(auto p:s.phase)check(p!=active);}}
void promote(State& s){for(unsigned j=0;j<N&&s.order[j];j++)s.phase[s.order[j]-1]=j==0?queued:waiting;}
void erase(State& s,unsigned i){unsigned j=0;while(j<N&&s.order[j]!=i+1)j++;check(j<N);for(;j+1<N;j++)s.order[j]=s.order[j+1];s.order[N-1]=0;promote(s);}
bool exact(State s,Ticket t){return t.owner<N&&t.epoch&&s.epoch[t.owner]==t.epoch;}
class Ledger {
 std::atomic<W> word{0};
 template<class F> bool change(F f){W old=word.load(std::memory_order_acquire);for(;;){State s=unpack(old);if(!f(s))return false;audit(s);W next=pack(s);check(next!=old);if(word.compare_exchange_weak(old,next,std::memory_order_acq_rel,std::memory_order_acquire)){word.notify_all();return true;}}}
public:
 Ticket submit(unsigned i){Ticket out{};bool ok=change([&](State& s){if(i>=N||s.closed||s.phase[i]!=idle||s.epoch[i]==limit)return false;out={i,++s.epoch[i]};unsigned j=0;while(j<N&&s.order[j])j++;check(j<N);s.order[j]=i+1;promote(s);return true;});return ok?out:Ticket{};}
 bool cancel(Ticket t){return change([&](State& s){if(!exact(s,t))return false;auto& p=s.phase[t.owner];if(p==waiting||p==queued){erase(s,t.owner);p=cancelled;return true;}if(p==active){p=revoked;return true;}return false;});}
 Ticket take(){Ticket out{};bool ok=change([&](State& s){if(s.closed||!s.order[0])return false;for(auto p:s.phase)if(p==active||p==revoked)return false;unsigned i=s.order[0]-1;erase(s,i);s.phase[i]=active;out={i,s.epoch[i]};return true;});return ok?out:Ticket{};}
 bool finish(Ticket t){return change([&](State& s){if(!exact(s,t))return false;auto& p=s.phase[t.owner];if(p!=active&&p!=revoked)return false;p=p==active?done:cancelled;return true;});}
 bool collect(Ticket t){return change([&](State& s){if(!exact(s,t))return false;auto& p=s.phase[t.owner];if(p!=done&&p!=cancelled)return false;p=idle;return true;});}
 void close(){change([](State& s){if(s.closed)return false;s.closed=true;for(auto& p:s.phase){if(p==queued||p==waiting)p=cancelled;else if(p==active)p=revoked;}s.order={};return true;});}
 Ticket await_take(){for(;;){W old=word.load(std::memory_order_acquire);if(auto t=take();t.epoch)return t;auto s=unpack(old);if(s.closed)return {};word.wait(old,std::memory_order_acquire);}}
 unsigned await_collect(Ticket t){for(;;){W old=word.load(std::memory_order_acquire);auto s=unpack(old);check(exact(s,t));unsigned p=s.phase[t.owner];if(p==done||p==cancelled){check(collect(t));return p;}word.wait(old,std::memory_order_acquire);}}
 bool lock_free() const {return word.is_lock_free();}
};
int main(){Ledger q;check(q.lock_free());constexpr unsigned rounds=2000;std::array<unsigned,N> completed{},canceled{};std::jthread consumer([&]{for(;;){auto t=q.await_take();if(!t.epoch)break;std::this_thread::yield();check(q.finish(t));}});std::array<std::jthread,N> producers;
 for(unsigned i=0;i<N;i++)producers[i]=std::jthread([&,i]{Ticket old{};for(unsigned n=0;n<rounds;n++){auto t=q.submit(i);check(t.epoch==n+1);if(n){check(!q.cancel(old)&&!q.finish(old)&&!q.collect(old));}if((i+n)%2==0)q.cancel(t);unsigned p=q.await_collect(t);if(p==done)completed[i]++;else {check(p==cancelled);canceled[i]++;}old=t;}});
 for(auto& p:producers){p.join();}q.close();consumer.join();unsigned d=0,c=0;for(unsigned i=0;i<N;i++){d+=completed[i];c+=canceled[i];}check(d+c==N*rounds);
 Ledger shut;auto a=shut.submit(0),b=shut.submit(1),z=shut.submit(2);check(shut.take().owner==0);shut.close();check(!shut.collect(a)&&!shut.submit(0).epoch);check(shut.await_collect(b)==cancelled&&shut.await_collect(z)==cancelled);check(shut.finish(a)&&shut.await_collect(a)==cancelled);check(!shut.await_take().epoch);
 std::cout<<"submissions="<<N*rounds<<" completed="<<d<<" cancelled="<<c<<" stale_checks="<<3*N*(rounds-1)<<" close_drain=1\n";
}
