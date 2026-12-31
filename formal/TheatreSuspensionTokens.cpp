// Host reference: fixed-capacity, nonblocking API; mutex serializes metadata.
#include <array>
#include <atomic>
#include <barrier>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <mutex>
#include <new>
#include <thread>
static thread_local bool count_alloc=false;
static std::atomic<unsigned long> allocs{0};
void* operator new(std::size_t n){if(count_alloc)++allocs;if(auto p=std::malloc(n?n:1))return p;throw std::bad_alloc();}
void* operator new[](std::size_t n){return ::operator new(n);}
void operator delete(void* p) noexcept{std::free(p);}
void operator delete[](void* p) noexcept{std::free(p);}
void operator delete(void* p,std::size_t) noexcept{std::free(p);}
void operator delete[](void* p,std::size_t) noexcept{std::free(p);}
void check(bool b){if(!b)std::abort();}
class Gate {
 enum Phase {idle,parked,runnable,claimed,cancelled};
 struct Slot{unsigned epoch=0;Phase phase=idle;};
 std::mutex mu;std::array<Slot,3> slots{};bool ready=false,closed=false;
 void audit(){for(auto s:slots){check(!(ready&&s.phase==parked));check(!(closed&&(s.phase==parked||s.phase==runnable)));}}
public:
 struct Token{const Gate* owner=nullptr;unsigned i=0,epoch=0;};
 enum Result {denied,rearmed,acquired};
private:
 bool exact(Token t){return t.owner==this&&t.i<slots.size()&&t.epoch&&slots[t.i].epoch==t.epoch;}
public:
 Token arm(unsigned i){std::lock_guard l(mu);if(closed||i>=slots.size())return {};auto& s=slots[i];if(s.phase!=idle||s.epoch==65535)return {};s.phase=ready?runnable:parked;++s.epoch;audit();return {this,i,s.epoch};}
 bool signal(){std::lock_guard l(mu);if(closed||ready)return false;ready=true;for(auto& s:slots)if(s.phase==parked)s.phase=runnable;audit();return true;}
 bool external_take(){std::lock_guard l(mu);if(!ready)return false;ready=false;audit();return true;}
 Result dispatch(Token t){std::lock_guard l(mu);if(!exact(t)||slots[t.i].phase!=runnable)return denied;auto& s=slots[t.i];if(!ready){s.phase=parked;audit();return rearmed;}ready=false;s.phase=claimed;audit();return acquired;}
 bool cancel(Token t){std::lock_guard l(mu);if(!exact(t))return false;auto& s=slots[t.i];if(s.phase!=parked&&s.phase!=runnable)return false;s.phase=cancelled;audit();return true;}
 bool collect(Token t){std::lock_guard l(mu);if(!exact(t))return false;auto& s=slots[t.i];if(s.phase!=claimed&&s.phase!=cancelled)return false;s.phase=idle;audit();return true;}
 void close(){std::lock_guard l(mu);closed=true;ready=false;for(auto& s:slots)if(s.phase==parked||s.phase==runnable)s.phase=cancelled;audit();}
};
int main(){
 Gate g,foreign;auto other=foreign.arm(0);Gate::Token previous{};
 count_alloc=true;
 for(unsigned e=1;e<=65535;++e){auto t=g.arm(0);check(t.epoch==e);check(!g.cancel(other));if(e>1)check(!g.cancel(previous)&&g.dispatch(previous)==Gate::denied&&!g.collect(previous));check(g.signal()&&g.external_take());check(g.dispatch(t)==Gate::rearmed);check(g.signal()&&g.dispatch(t)==Gate::acquired);check(!g.cancel(t)&&g.collect(t));previous=t;}
 check(!g.arm(0).epoch);auto remaining=g.arm(1);g.close();check(g.collect(remaining)&&!g.signal());count_alloc=false;
 constexpr unsigned rounds=1000;unsigned claimed=0,rearmed=0,denied=0;
 for(unsigned n=0;n<rounds;++n){Gate q;auto t=q.arm(0),b=q.arm(1);check(q.signal());std::barrier start(3);Gate::Result result=Gate::denied;
  std::jthread actor([&]{start.arrive_and_wait();count_alloc=true;result=q.dispatch(t);count_alloc=false;});
  std::jthread competitor([&]{start.arrive_and_wait();count_alloc=true;q.external_take();count_alloc=false;});
  start.arrive_and_wait();count_alloc=true;if(n%2)q.cancel(t);else q.close();count_alloc=false;actor.join();competitor.join();
  count_alloc=true;q.close();check(q.collect(t)&&q.collect(b));check(q.dispatch(t)==Gate::denied&&!q.cancel(t));count_alloc=false;
  claimed+=result==Gate::acquired;rearmed+=result==Gate::rearmed;denied+=result==Gate::denied;
 }
 check(claimed+rearmed+denied==rounds&&allocs.load()==0);
 std::cout<<"generations=65535 stale_checks=196602 forced_rearms=65535 races="<<rounds<<" claimed="<<claimed<<" rearmed="<<rearmed<<" denied="<<denied<<" ordinary_new_calls="<<allocs.load()<<'\n';
}
