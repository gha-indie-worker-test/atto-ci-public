// Host reference: serialized generation-fenced pins, in-flight operations and heap reclamation.
// Endpoint and each individual ticket must outlive and be externally synchronized with their own calls.
#include <array>
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <limits>
#include <memory>
#include <mutex>
#include <optional>
#include <thread>
#include <utility>
using U=std::uint64_t;
constexpr U top=std::numeric_limits<U>::max();
void check(bool b){if(!b)std::abort();}
struct Census {std::atomic<unsigned> alloc{0},freed{0};};
struct Snapshot {U version,payload;bool operator==(const Snapshot&)const=default;};
struct Token {U owner,generation;unsigned index;};
struct Slot {Snapshot value{};unsigned pins=0;};
struct Storage {std::array<Slot,3> slots{};unsigned current=0;};
struct Delete {Census* count;void operator()(Storage* p)const noexcept{delete p;++count->freed;}};
U identity(){static std::atomic<U> last=0;auto n=last.load(std::memory_order_relaxed);while(n!=top){if(last.compare_exchange_weak(n,n+1,std::memory_order_relaxed))return n+1;}return 0;}
struct Control {
  struct Handle {U generation=0;unsigned slot=0;bool live=false;};
  std::mutex gate;std::shared_ptr<Census> count;
  std::unique_ptr<Storage,Delete> storage;
  const U owner;std::array<Handle,2> handles{};unsigned ops=0,pins=0;bool retired=false;
  explicit Control(std::shared_ptr<Census> c,U seed):count(std::move(c)),storage(new Storage,Delete{count.get()}),owner(identity()){
    ++count->alloc;check(owner!=0);for(auto& h:handles)h.generation=seed;
  }
  void collect(){if(retired&&!ops&&!pins)storage.reset();}
  bool matches(Token t)const{return t.owner==owner&&t.index<handles.size()&&t.generation!=0&&handles[t.index].live&&handles[t.index].generation==t.generation;}
  bool release(Token t){if(!matches(t))return false;auto& h=handles[t.index];check(storage&&pins&&storage->slots[h.slot].pins);--storage->slots[h.slot].pins;--pins;h.live=false;collect();return true;}
};
class Op;
class Pin {
  friend class Op;std::shared_ptr<Control> c;Token t;
  Pin(const std::shared_ptr<Control>& p,Token tok):c(p),t(tok){}
public:
  Pin(const Pin&)=delete;Pin& operator=(const Pin&)=delete;Pin(Pin&&)=default;Pin& operator=(Pin&&)=delete;
  ~Pin(){reset();}Token token()const{return t;}
  bool reset(){auto p=std::move(c);if(!p)return false;std::lock_guard lock(p->gate);return p->release(t);}
  std::optional<Snapshot> read()const{if(!c)return {};std::lock_guard lock(c->gate);if(!c->matches(t))return {};check(bool(c->storage));return c->storage->slots[c->handles[t.index].slot].value;}
};
class Endpoint;
class Op {
  friend class Endpoint;std::shared_ptr<Control> c;explicit Op(const std::shared_ptr<Control>& p):c(p){}
public:
  enum class Status{ok,stale,full,exhausted,retired,closed};
  Op(const Op&)=delete;Op& operator=(const Op&)=delete;Op(Op&&)=default;Op& operator=(Op&&)=delete;
  ~Op(){reset();}
  void reset(){auto p=std::move(c);if(!p)return;std::lock_guard lock(p->gate);check(p->ops&&p->storage);--p->ops;p->collect();}
  std::optional<Snapshot> read()const{if(!c)return {};std::lock_guard lock(c->gate);check(bool(c->storage));return c->storage->slots[c->storage->current].value;}
  std::optional<Snapshot> read_token(Token t)const{if(!c)return {};std::lock_guard lock(c->gate);if(!c->matches(t))return {};check(bool(c->storage));return c->storage->slots[c->handles[t.index].slot].value;}
  std::optional<Pin> pin(){if(!c)return {};std::lock_guard lock(c->gate);if(c->retired)return {};check(bool(c->storage));for(unsigned i=0;i<c->handles.size();++i){auto& h=c->handles[i];if(!h.live&&h.generation!=top){++h.generation;h.live=true;h.slot=c->storage->current;++c->pins;++c->storage->slots[h.slot].pins;return Pin(c,Token{c->owner,h.generation,i});}}return {};}
  Status publish(U expected,U payload){if(!c)return Status::closed;std::lock_guard lock(c->gate);if(c->retired)return Status::retired;check(bool(c->storage));auto& s=*c->storage;auto v=s.slots[s.current].value.version;if(v!=expected)return Status::stale;if(v==top)return Status::exhausted;for(unsigned i=0;i<s.slots.size();++i)if(i!=s.current&&!s.slots[i].pins){s.slots[i].value={v+1,payload};s.current=i;return Status::ok;}return Status::full;}
};
class Endpoint {
  std::shared_ptr<Control> c;
public:
  explicit Endpoint(std::shared_ptr<Census> count,U seed=0):c(std::make_shared<Control>(std::move(count),seed)){}
  Endpoint(const Endpoint&)=delete;Endpoint& operator=(const Endpoint&)=delete;
  ~Endpoint(){retire();}
  std::optional<Op> begin(){std::lock_guard lock(c->gate);if(c->retired||c->ops==2)return {};check(bool(c->storage));++c->ops;return Op(c);}
  void retire(){std::lock_guard lock(c->gate);c->retired=true;c->collect();}
};
#ifndef FENCED_RECLAIM_NO_MAIN
int main(){using S=Op::Status;auto counts=std::make_shared<Census>();
  {Endpoint e(counts),other(counts);auto op=e.begin(),foreign=other.begin();auto a=op->pin();auto old=a->token();check(!foreign->read_token(old));check(op->publish(0,11)==S::ok);auto b=op->pin();check(!op->pin());check(op->publish(1,22)==S::ok);check(op->publish(2,33)==S::full);check(a->read()==Snapshot{0,0}&&b->read()==Snapshot{1,11});check(a->reset()&&!a->reset()&&!op->read_token(old));auto fresh=op->pin();check(fresh&&fresh->token().generation==old.generation+1&&!op->read_token(old));e.retire();check(!e.begin()&&!op->pin()&&op->publish(2,33)==S::retired);op.reset();check(counts->freed==0&&fresh->read()==Snapshot{2,22});b.reset();check(counts->freed==0);fresh.reset();check(counts->freed==1);}
  {Endpoint e(counts,top-1);auto op=e.begin();auto a=op->pin();check(a&&a->token().generation==top);a.reset();auto b=op->pin();check(b&&b->token().generation==top);b.reset();check(!op->pin());}
  {std::optional<Op> op;std::optional<Pin> pin;{Endpoint e(counts);op.emplace(std::move(*e.begin()));pin.emplace(std::move(*op->pin()));}check(op->read()==Snapshot{0,0}&&pin->read()==Snapshot{0,0});op.reset();check(pin->read()==Snapshot{0,0});pin.reset();}
  unsigned pub=0,ret=0,admit=0,reject=0;
  for(unsigned i=0;i<300;++i){Endpoint e(counts);auto op=e.begin();auto pin=op->pin();auto before=counts->freed.load();std::atomic<bool> start=false;auto wait=[&]{while(!start.load(std::memory_order_acquire))std::this_thread::yield();};
    std::thread a([&]{wait();auto s=op->publish(0,1);if(s==S::ok)++pub;else{check(s==S::retired);++ret;}op.reset();});
    std::thread b([&]{wait();check(pin->read()==Snapshot{0,0});pin.reset();});
    std::thread r([&]{wait();e.retire();});
    std::thread n([&]{wait();auto o=e.begin();if(o){++admit;check(o->read().has_value());}else ++reject;});
    start.store(true,std::memory_order_release);a.join();b.join();r.join();n.join();check(counts->freed==before+1&&!e.begin());e.retire();check(counts->freed==before+1);
  }
  check(counts->alloc==304&&counts->freed==304&&pub+ret==300&&admit+reject==300);
  std::cout<<"races=300 allocated="<<counts->alloc<<" freed="<<counts->freed<<" published="<<pub<<" retired="<<ret<<" admitted="<<admit<<" rejected="<<reject<<'\n';
}
#endif
